const { Server } = require("socket.io");

const onlineUsers = new Map();

function getCorsOrigin() {
  const configuredOrigin = process.env.SOCKET_IO_CORS_ORIGIN;

  if (!configuredOrigin) {
    return undefined;
  }

  return configuredOrigin.split(",").map((origin) => origin.trim());
}

function addOnlineUser(userId, socketId) {
  const socketIds = onlineUsers.get(userId) || new Set();

  socketIds.add(socketId);
  onlineUsers.set(userId, socketIds);
}

function removeOnlineUser(userId, socketId) {
  const socketIds = onlineUsers.get(userId);

  if (!socketIds) {
    return;
  }

  socketIds.delete(socketId);

  if (socketIds.size === 0) {
    onlineUsers.delete(userId);
  }
}

function getOnlineUserIds() {
  return Array.from(onlineUsers.keys());
}

async function getOnlineUsers(prisma) {
  const onlineUserIds = getOnlineUserIds();

  if (onlineUserIds.length === 0) {
    return [];
  }

  return prisma.user.findMany({
    where: {
      id: {
        in: onlineUserIds,
      },
    },
    select: {
      id: true,
      name: true,
      email: true,
      image: true,
    },
  });
}

async function broadcastPresence(io, prisma) {
  const onlineUserIds = getOnlineUserIds();
  const users = await getOnlineUsers(prisma);

  io.emit("presence:update", {
    onlineUserIds,
    onlineUsers: users,
  });
}

function getMessageError(error) {
  if (error instanceof Error) {
    return error.message;
  }

  return "Unable to send message";
}

function serializeMessage(message, currentUserId) {
  const isMine = message.senderId === currentUserId;

  return {
    id: message.id,
    conversationId: message.conversationId,
    senderId: message.senderId,
    body: message.body,
    type: message.type,
    createdAt: message.createdAt.toISOString(),
    author: isMine
      ? "You"
      : message.sender.name || message.sender.email || "User",
    mine: isMine,
  };
}

async function createMessage({ prisma, senderId, conversationId, body }) {
  const trimmedBody = typeof body === "string" ? body.trim() : "";

  if (!conversationId) {
    throw new Error("Conversation id is required");
  }

  if (!trimmedBody) {
    throw new Error("Message body is required");
  }

  if (trimmedBody.length > 2000) {
    throw new Error("Message body is too long");
  }

  const conversation = await prisma.conversation.findFirst({
    where: {
      id: conversationId,
      participants: {
        some: {
          userId: senderId,
        },
      },
    },
    include: {
      participants: {
        select: {
          userId: true,
        },
      },
    },
  });

  if (!conversation) {
    throw new Error("Conversation not found");
  }

  const message = await prisma.message.create({
    data: {
      conversationId,
      senderId,
      body: trimmedBody,
    },
    include: {
      sender: {
        select: {
          name: true,
          email: true,
        },
      },
    },
  });

  return {
    message,
    recipientUserIds: conversation.participants.map(
      (participant) => participant.userId,
    ),
  };
}

function getAuthSecret() {
  return process.env.SOCKET_TOKEN_SECRET ||
    process.env.AUTH_SECRET ||
    process.env.NEXTAUTH_SECRET;
}

function isSecureCookie() {
  return process.env.NEXTAUTH_URL?.startsWith("https://") ?? false;
}

function getSocketRequest(socket) {
  return {
    headers: {
      authorization: socket.handshake.headers.authorization,
      cookie: socket.handshake.headers.cookie,
    },
  };
}

async function getUserIdFromSocketToken(socket, secret) {
  const token = socket.handshake.auth?.token;

  if (!token) {
    return null;
  }

  const { jwtVerify } = await import("jose");
  const encodedSecret = new TextEncoder().encode(secret);
  const { payload } = await jwtVerify(token, encodedSecret);

  return typeof payload.sub === "string" ? payload.sub : null;
}

async function getUserIdFromNextAuthCookie(socket, secret, getToken) {
  if (!getToken) {
    return null;
  }

  const token = await getToken({
    req: getSocketRequest(socket),
    secret,
    secureCookie: isSecureCookie(),
  });

  return typeof token?.id === "string" ? token.id : null;
}

function attachSocketServer(httpServer, { prisma, getToken } = {}) {
  if (!prisma) {
    throw new Error("Prisma client is required for Socket.IO");
  }

  const io = new Server(httpServer, {
    path: "/api/socket",
    cors: {
      origin: getCorsOrigin(),
      methods: ["GET", "POST"],
    },
  });

  io.use(async (socket, next) => {
    try {
      const secret = getAuthSecret();

      if (!secret) {
        next(new Error("Socket auth is not configured"));
        return;
      }

      const userId =
        (await getUserIdFromSocketToken(socket, secret)) ||
        (await getUserIdFromNextAuthCookie(socket, secret, getToken));

      if (!userId) {
        next(new Error("Unauthorized socket"));
        return;
      }

      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true },
      });

      if (!user) {
        next(new Error("Unauthorized socket"));
        return;
      }

      socket.data.userId = user.id;
      next();
    } catch (error) {
      next(new Error("Unauthorized socket"));
    }
  });

  io.on("connection", (socket) => {
    const userId = socket.data.userId;
    const emitPresence = () => {
      broadcastPresence(io, prisma).catch((error) => {
        console.error("[socket.io] failed to broadcast presence", error);
      });
    };

    console.log(`[socket.io] connected: ${socket.id} (${userId})`);
    addOnlineUser(userId, socket.id);
    emitPresence();
    socket.join(userId);

    socket.on("message:send", async ({ conversationId, body } = {}, ack) => {
      try {
        const { message, recipientUserIds } = await createMessage({
          prisma,
          senderId: userId,
          conversationId,
          body,
        });

        for (const recipientUserId of recipientUserIds) {
          io.to(recipientUserId).emit(
            "message:new",
            serializeMessage(message, recipientUserId),
          );
        }

        if (typeof ack === "function") {
          ack({ ok: true, messageId: message.id });
        }
      } catch (error) {
        const message = getMessageError(error);

        console.error("[socket.io] failed to send message", error);
        socket.emit("message:error", { message });

        if (typeof ack === "function") {
          ack({ ok: false, error: message });
        }
      }
    });

    socket.on("mark_chat_as_read", async ({ conversationId, lastMessageId } = {}, ack) => {
      try {
        if (!conversationId || !lastMessageId) {
          if (typeof ack === "function") {
            ack({ ok: false, error: "Missing parameters" });
          }
          return;
        }

        const lastReadMessageId = lastMessageId;

        const message = await prisma.message.findFirst({
          where: {
            id: lastMessageId,
            conversationId,
            conversation: {
              participants: {
                some: {
                  userId,
                },
              },
            },
          },
          select: {
            id: true,
          },
        });

        if (!message) {
          if (typeof ack === "function") {
            ack({ ok: false, error: "Message not found" });
          }
          return;
        }

        await prisma.conversationParticipant.update({
          where: {
            conversationId_userId: {
              conversationId,
              userId,
            },
          },
          data: {
            lastReadMessageId,
          },
        });

        const participants = await prisma.conversationParticipant.findMany({
          where: {
            conversationId,
          },
          select: {
            userId: true,
          },
        });

        for (const participant of participants) {
          io.to(participant.userId).emit("recipient_read_chat", {
            conversationId,
            userId,
            lastReadMessageId,
          });
        }

        if (typeof ack === "function") {
          ack({ ok: true });
        }
      } catch (error) {
        console.error("[socket.io] failed to process read receipt:", error);

        if (typeof ack === "function") {
          ack({ ok: false, error: "Internal database error" });
        }
      }
    });

    socket.on("disconnect", (reason) => {
      removeOnlineUser(userId, socket.id);
      emitPresence();
      socket.leave(userId);

      console.log(`[socket.io] disconnected: ${socket.id} (${reason})`);
    });
  });

  return io;
}

module.exports = {
  attachSocketServer,
};
