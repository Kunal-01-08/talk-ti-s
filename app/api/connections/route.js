// app/api/connections/route.js

import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

function serializeMessage(message, currentUserId) {
  let isMine=message.senderId===currentUserId
  return {
    id: message.id,
    conversationId: message.conversationId,
    senderId: message.senderId,
    body: message.body,
    type: message.type,
    createdAt: message.createdAt.toISOString(),
    mine:isMine,
    author: isMine?"You":(message.sender.name || message.sender.email || "User"),
  };
}

function getUnreadCount(conversation, currentUserId) {
  const currentParticipant = conversation.participants.find(
    (participant) => participant.userId === currentUserId
  );
  const lastReadMessageId = currentParticipant?.lastReadMessageId;
  const lastReadIndex = lastReadMessageId
    ? conversation.messages.findIndex((message) => message.id === lastReadMessageId)
    : -1;

  return conversation.messages
    .slice(lastReadIndex + 1)
    .filter((message) => message.senderId !== currentUserId).length;
}

function serializeConversation(conversation, currentUserId) {
  const otherParticipant = conversation.participants.find(
    (participant) => participant.userId !== currentUserId
  );
  const otherUser = otherParticipant?.user;
  const lastMessage = conversation.messages.at(-1);
  const isGroup = conversation.type === "GROUP";
  const fallbackGroupName = conversation.participants
    .filter((participant) => participant.userId !== currentUserId)
    .map((participant) => participant.user.name || participant.user.email)
    .filter(Boolean)
    .join(", ");

  // 1. Construct a clean dictionary mapping: userId -> lastReadMessageId
  const watermarks = {};
  conversation.participants.forEach((participant) => {
    watermarks[participant.userId] = participant.lastReadMessageId || null;
  });

  return {
    id: conversation.id,
    type: conversation.type.toLowerCase(),
    name: isGroup
      ? conversation.name || fallbackGroupName || "Group conversation"
      : otherUser?.name || otherUser?.email || "Direct conversation",
    image: isGroup ? conversation.image || null : otherUser?.image || null,
    detail: lastMessage?.body || "No messages yet",
    time: lastMessage?.createdAt?.toISOString() || null,
    unread: getUnreadCount(conversation, currentUserId),
    
    // 2. Inject the watermarks dictionary directly into the state payload
    memberWatermarks: watermarks,

    participantUserIds: conversation.participants.map((participant) => participant.userId),
    participants: conversation.participants.map((participant) => ({
      userId: participant.userId,
      role: participant.role,
      user: participant.user,
    })),
    messages: conversation.messages.map((message) => serializeMessage(message, currentUserId)),
  };
}


function serializeConversationSummary(conversation, currentUserId) {
  const otherParticipant = conversation.participants.find(
    (participant) => participant.userId !== currentUserId
  );
  const otherUser = otherParticipant?.user;
  const isGroup = conversation.type === "GROUP";
  const fallbackGroupName = conversation.participants
    .filter((participant) => participant.userId !== currentUserId)
    .map((participant) => participant.user.name || participant.user.email)
    .filter(Boolean)
    .join(", ");

  return {
    id: conversation.id,
    type: conversation.type.toLowerCase(),
    name: isGroup
      ? conversation.name || fallbackGroupName || "Group conversation"
      : otherUser?.name || otherUser?.email || "Direct conversation",
    image: isGroup ? conversation.image || null : otherUser?.image || null,
    participantUserIds: conversation.participants.map((participant) => participant.userId),
    participants: conversation.participants.map((participant) => ({
      userId: participant.userId,
      role: participant.role,
      user: participant.user,
    })),
  };
}

const conversationInclude = {
  participants: {
    include: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          image: true,
        },
      },
    },
  },
  messages: {
    orderBy: {
      createdAt: "asc",
    },
    include: {
      sender: {
        select: {
          name: true,
          email: true,
        },
      },
    },
  },
};

const conversationSummaryInclude = {
  participants: {
    include: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          image: true,
        },
      },
    },
  },
};

export async function GET() {
  try {
    const session = await auth();

    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const userId = session.user.id;
    const conversations = await prisma.conversation.findMany({
      where: {
        participants: {
          some: {
            userId,
          },
        },
      },
      
      include: conversationInclude,
      orderBy: {
        id: "desc",
      },
    });

    return NextResponse.json({
      conversations: conversations.map((conversation) =>
        serializeConversation(conversation, userId)
      ),
    });
  } catch (error) {
    console.error(error);

    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 }
    );
  }
}

export async function POST(req) {
  try {
    const session = await auth();

    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const { userId2, participantId, participantIds, email, name, type } = await req.json();
    const userId = session.user.id;
    const conversationType = typeof type === "string" ? type.toUpperCase() : "DIRECT";

    if (conversationType === "GROUP") {
      const groupName = typeof name === "string" ? name.trim() : "";
      const requestedParticipantIds = Array.isArray(participantIds)
        ? Array.from(
            new Set(
              participantIds.filter(
                (id) => typeof id === "string" && id && id !== userId
              )
            )
          )
        : [];

      if (!groupName) {
        return NextResponse.json(
          { error: "Group name is required" },
          { status: 400 }
        );
      }

      if (requestedParticipantIds.length < 2) {
        return NextResponse.json(
          { error: "Choose at least two people for a group" },
          { status: 400 }
        );
      }

      const targetUsers = await prisma.user.findMany({
        where: {
          id: {
            in: requestedParticipantIds,
          },
        },
        select: {
          id: true,
        },
      });

      if (targetUsers.length !== requestedParticipantIds.length) {
        return NextResponse.json(
          { error: "One or more selected users were not found" },
          { status: 404 }
        );
      }

      const conversation = await prisma.conversation.create({
        data: {
          type: "GROUP",
          name: groupName,
          createdById: userId,
          participants: {
            create: [
              {
                userId,
                role: "ADMIN",
              },
              ...targetUsers.map((targetUser) => ({
                userId: targetUser.id,
              })),
            ],
          },
        },
        include: conversationSummaryInclude,
      });

      return NextResponse.json(
        serializeConversationSummary(conversation, userId),
        { status: 201 }
      );
    }

    if (conversationType !== "DIRECT") {
      return NextResponse.json(
        { error: "Conversation type is invalid" },
        { status: 400 }
      );
    }

    const requestedParticipant = userId2 || participantId;

    if (!requestedParticipant && !email) {
      return NextResponse.json(
        { error: "Participant id is required" },
        { status: 400 } 
      );
    }

    const targetUser = await prisma.user.findFirst({
      where: requestedParticipant
        ? { id: requestedParticipant }
        : { email },
      select: {
        id: true,
      },
    });

    if (!targetUser) {
      return NextResponse.json(
        { error: "User not found" },
        { status: 404 }
      );
    }

    if (userId === targetUser.id) {
      return NextResponse.json(
        { error: "Cannot create conversation with yourself" },
        { status: 400 }
      );
    }

    const existingConversation = await prisma.conversation.findFirst({
      where: {
        type: "DIRECT",
        AND: [
          {
            participants: {
              some: {
                userId,
              },
            },
          },
          {
            participants: {
              some: {
                userId: targetUser.id,
              },
            },
          },
        ],
      },
      include: conversationSummaryInclude,
    });

    if (existingConversation) {
      return NextResponse.json(
        serializeConversationSummary(existingConversation, userId),
        { status: 200 }
      );
    }

    const conversation =
      await prisma.conversation.create({
        data: {
          type: "DIRECT",
          createdById: userId,

          participants: {
            create: [
              {
                userId,
              },
              {
                userId: targetUser.id,
              },
            ],
          },
        },

        include: conversationSummaryInclude,
      });

    return NextResponse.json(
      serializeConversationSummary(conversation, userId),
      { status: 201 }
    );

  } catch (error) {
    console.error(error);

    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 }
    );
  }
}
