"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import styles from "./page.module.css";
import { socket } from "@/lib/socket";

function formatMessageTime(createdAt) {
  const date = createdAt ? new Date(createdAt) : new Date();

  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatConnectionTime(createdAt) {
  if (!createdAt) {
    return "";
  }

  return formatMessageTime(createdAt);
}

function isMessageReadThrough(messages, messageId, lastReadMessageId) {
  if (!lastReadMessageId) {
    return false;
  }

  const messageIndex = messages.findIndex(
    (currentMessage) => currentMessage.id === messageId,
  );
  const lastReadIndex = messages.findIndex(
    (currentMessage) => currentMessage.id === lastReadMessageId,
  );

  return messageIndex !== -1 && lastReadIndex !== -1 && messageIndex <= lastReadIndex;
}

export default function ConnectionsPage() {
  const { data: session, status: sessionStatus } = useSession();
  const [socketStatus, setSocketStatus] = useState("Connecting");
  const [onlineUsers, setOnlineUsers] = useState([]);
  const [connectionType, setConnectionType] = useState("direct");
  const [Connections, setConnections] = useState([]);
  const [connectionsStatus, setConnectionsStatus] = useState("idle");
  const [connectionsError, setConnectionsError] = useState("");
  const [draftMessage, setDraftMessage] = useState("");
  const [messageError, setMessageError] = useState("");
  const [selectedConversationId, setSelectedConversationId] = useState("");
  const [isMobileChatOpen, setIsMobileChatOpen] = useState(false);
  const selectedConversationIdRef = useRef("");
  const isAuthenticated = Boolean(session?.user?.id);
  const displayedSocketStatus =
    sessionStatus === "loading" || isAuthenticated ? socketStatus : "Offline";
  const socketStatusClass =
    displayedSocketStatus === "Live"
      ? styles.socketStatusLive
      : displayedSocketStatus === "Offline"
        ? styles.socketStatusOffline
        : displayedSocketStatus === "Connection error"
          ? styles.socketStatusError
          : styles.socketStatusConnecting;

  const groupConnections = useMemo(() => {
    return Connections.filter((connection) => connection.type === "group");
  }, [Connections]);
  const directConnections = useMemo(() => {
    return Connections.filter((connection) => connection.type === "direct");
  }, [Connections]);
  const visibleConnections =
    connectionType === "direct" ? directConnections : groupConnections;
  const selectedConnection =
    visibleConnections.find(
      (connection) => connection.id === selectedConversationId,
    ) || null;

  const displayedOnlineUsers = isAuthenticated ? onlineUsers : [];
  const onlineUserCount = displayedOnlineUsers.length;

  useEffect(() => {
    selectedConversationIdRef.current = selectedConversationId;
  }, [selectedConversationId]);

  const loadConnections = useCallback(async () => {
    setConnectionsStatus("loading");
    setConnectionsError("");

    const response = await fetch("/api/connections");
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Unable to load connections");
    }

    const nextConnections = data.conversations || [];
    const firstDirectConnection = nextConnections.find(
      (connection) => connection.type === "direct",
    );

    setConnections(nextConnections);
    setSelectedConversationId(
      (currentId) =>
        currentId || firstDirectConnection?.id || nextConnections[0]?.id || "",
    );
    setConnectionsStatus("ready");

    return nextConnections;
  }, []);

  const refreshConnections = useCallback(async () => {
    const response = await fetch("/api/connections");
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Unable to load connections");
    }

    const nextConnections = data.conversations || [];

    setConnections(nextConnections);
    setSelectedConversationId(
      (currentId) =>
        currentId ||
        nextConnections.find((connection) => connection.type === connectionType)?.id ||
        nextConnections[0]?.id ||
        "",
    );

    return nextConnections;
  }, [connectionType]);

  useEffect(() => {
    if (sessionStatus === "loading") {
      return;
    }

    if (!isAuthenticated) {
      socket.disconnect();
      return;
    }

    function onConnect() {
      setSocketStatus("Live");
    }

    function onDisconnect() {
      setSocketStatus("Offline");
      setOnlineUsers([]);
    }

    function onConnectError() {
      setSocketStatus("Connection error");
    }

    function onPresenceUpdate({ onlineUsers: updatedOnlineUsers = [] } = {}) {
      setOnlineUsers(updatedOnlineUsers);
    }
    function handleRecipientReadReceipt({
      conversationId,
      userId,
      lastReadMessageId,
    }) {
      let didUpdateConversation = false;

      setConnections((currentConnections) =>
        currentConnections.map((connection) => {
          if (connection.id === conversationId) {
            didUpdateConversation = true;

            return {
              ...connection,
              memberWatermarks: {
                ...connection.memberWatermarks,
                [userId]: lastReadMessageId,
              },
            };
          }
          return connection;
        }),
      );

      if (didUpdateConversation) {
        refreshConnections().catch((error) => {
          setConnectionsStatus("error");
          setConnectionsError(
            error instanceof Error
              ? error.message
              : "Unable to load connections",
          );
        });
      }
    }
    function onNewMessage(message) {
      setMessageError("");
      let shouldRefreshConnections = false;

      setConnections((currentConnections) => {
        // 1. Find the target conversation first to check for duplicates safely
        const targetChat = currentConnections.find(
          (conn) => conn.id === message.conversationId,
        );

        // 2. If the conversation doesn't exist in memory yet, refresh conversations for newly added groups.
        if (!targetChat) {
          shouldRefreshConnections = true;
          return currentConnections;
        }

        // If the message is a duplicate, return state unchanged.
        const isDuplicate = targetChat?.messages?.some(
          (msg) => msg.id === message.id,
        );
        if (isDuplicate) {
          return currentConnections;
        }

        // 3. Process the entire update in a single, high-performance map loop
        return currentConnections.map((connection) => {
          if (connection.id === message.conversationId) {
            const isViewingConversation =
              selectedConversationIdRef.current === message.conversationId;

            return {
              ...connection,
              // Update sidebar overview metadata
              detail: message.body,
              time: message.createdAt,
              unread:
                !message.mine && !isViewingConversation
                  ? (connection.unread || 0) + 1
                  : connection.unread || 0,
              // Append the new formatted message to the history thread
              messages: [
                ...(connection.messages || []),
                {
                  ...message,
                  time: formatMessageTime(message.createdAt),
                },
              ],
            };
          }
          return connection;
        });
      });

      if (shouldRefreshConnections) {
        loadConnections().catch((error) => {
          setConnectionsStatus("error");
          setConnectionsError(
            error instanceof Error
              ? error.message
              : "Unable to load connections",
          );
        });
      }
    }

    function onMessageError({ message = "Unable to send message" } = {}) {
      setMessageError(message);
    }

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("connect_error", onConnectError);
    socket.on("presence:update", onPresenceUpdate);
    socket.on("message:new", onNewMessage);
    socket.on("message:error", onMessageError);
    socket.on("recipient_read_chat", handleRecipientReadReceipt);

    if (socket.connected) {
      onConnect();
    } else {
      socket.connect();
    }

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("connect_error", onConnectError);
      socket.off("presence:update", onPresenceUpdate);
      socket.off("message:new", onNewMessage);
      socket.off("message:error", onMessageError);
      socket.off("recipient_read_chat", handleRecipientReadReceipt);
      socket.disconnect();
    };
  }, [isAuthenticated, loadConnections, refreshConnections, sessionStatus]);

  useEffect(() => {
    if (sessionStatus === "loading") {
      return;
    }

    if (!isAuthenticated) {
      queueMicrotask(() => {
        setConnections([]);

        setSelectedConversationId("");
        setConnectionsStatus("idle");
      });
      return;
    }

    let ignore = false;

    queueMicrotask(() => {
      if (ignore) {
        return;
      }

      loadConnections().catch((error) => {
        if (!ignore) {
          setConnectionsStatus("error");
          setConnectionsError(
            error instanceof Error
              ? error.message
              : "Unable to load connections",
          );
        }
      });
    });

    return () => {
      ignore = true;
    };
  }, [isAuthenticated, loadConnections, sessionStatus]);

  useEffect(() => {
    if (!isAuthenticated || connectionsStatus !== "ready") {
      return;
    }

    const intervalId = window.setInterval(() => {
      refreshConnections().catch((error) => {
        setConnectionsError(
          error instanceof Error ? error.message : "Unable to load connections",
        );
      });
    }, 2000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [connectionsStatus, isAuthenticated, refreshConnections]);

  function handleSelectConnection(connectionId) {
    setSelectedConversationId(connectionId);
    setMessageError("");
    setIsMobileChatOpen(true);
  }

  function handleMessageSubmit(event) {
    event.preventDefault();

    const body = draftMessage.trim();

    if (
      !body ||
      !isAuthenticated ||
      !selectedConversationId ||
      !socket.connected
    ) {
      return;
    }

    setDraftMessage("");
    setMessageError("");
    socket.emit(
      "message:send",
      { conversationId: selectedConversationId, body: body },
      (response) => {
        if (!response?.ok) {
          setDraftMessage(body);
          setMessageError(response?.error || "Unable to send message");
        }
      },
    );
  }

  useEffect(() => {
    if (!isAuthenticated) {
      return;
    }

    // 1. Get the absolute newest message on your screen
    const messagesArray = selectedConnection?.messages || [];
    const latestMessage = messagesArray[messagesArray.length - 1];

    if (!latestMessage) return;

    // 2. GUARD CLAUSE 1: Is the message from someone else? (Don't read-receipt yourself)
    const isFromSomeoneElse = !latestMessage.mine;

    // 3. GUARD CLAUSE 2: Are you currently looking at this conversation?
    const isLookingAtThisChat =
      selectedConversationId === latestMessage.conversationId;

    // 4. If both conditions are met, tell the server immediately!
    if (isFromSomeoneElse && isLookingAtThisChat) {
      if (selectedConnection.memberWatermarks?.[session?.user?.id] === latestMessage.id) {
        return;
      }

      queueMicrotask(() => {
        setConnections((currentConnections) =>
          currentConnections.map((connection) => {
            if (connection.id !== selectedConversationId) {
              return connection;
            }

            return {
              ...connection,
              unread: 0,
              memberWatermarks: {
                ...connection.memberWatermarks,
                [session.user.id]: latestMessage.id,
              },
            };
          }),
        );
      });

      socket.emit(
        "mark_chat_as_read",
        {
          conversationId: selectedConversationId,
          lastMessageId: latestMessage.id,
        },
        (response) => {
          if (!response?.ok) {
            setMessageError(response?.error || "Unable to update read status");
          }
        },
      );
    }
  }, [isAuthenticated, selectedConnection, selectedConversationId, session?.user?.id]);

  return (
    <main
      className={`${styles.workspace} ${
        isMobileChatOpen ? styles.mobileChatOpen : ""
      }`}
    >
      <aside className={styles.onlineStrip} aria-label="Online users">
        <div className={styles.brandBadge}>Tt</div>
        <div className={styles.onlineList}>
          {displayedOnlineUsers.map((user) => (
            <div className={styles.onlineUser} key={user.id}>
              <div className={styles.onlineAvatar} aria-hidden="true">
                {user.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={user.image} alt="" />
                ) : (
                  (user.name || user.email || "U").charAt(0).toUpperCase()
                )}
              </div>
              <span className={styles.presenceDot} aria-hidden="true" />
              <span className={styles.onlineTooltip}>
                {user.name || user.email || "Online user"}
              </span>
            </div>
          ))}
        </div>
      </aside>

      <section className={styles.connectionPane} aria-label="Connections">
        <header className={styles.connectionHeader}>
          <div className={styles.connectionTitleRow}>
            <div>
              <p className={styles.eyebrow}>Connections</p>
              <h1>Inbox</h1>
            </div>
            <div className={styles.connectionActions}>
              {isAuthenticated ? (
                <Link
                  className={styles.createConnectionLink}
                  href="/createconnections"
                >
                  Create
                </Link>
              ) : (
                <Link className={styles.createConnectionLink} href="/">
                  Sign up
                </Link>
              )}
              <div className={`${styles.socketStatus} ${socketStatusClass}`}>
                <span className={styles.socketStatusDot} aria-hidden="true" />
                {displayedSocketStatus}
              </div>
            </div>
          </div>
          <div className={styles.presenceSummary}>
            {onlineUserCount === 1
              ? "1 user online"
              : `${onlineUserCount} users online`}
          </div>
          <div
            className={styles.segmentedControl}
            role="tablist"
            aria-label="Connection type"
          >
            <button
              className={
                connectionType === "direct"
                  ? styles.segmentActive
                  : styles.segment
              }
              type="button"
              role="tab"
              aria-selected={connectionType === "direct"}
              onClick={() => {
                setConnectionType("direct");
                setSelectedConversationId(directConnections[0]?.id || "");
                setIsMobileChatOpen(false);
              }}
            >
              Direct
            </button>
            <button
              className={
                connectionType === "group"
                  ? styles.segmentActive
                  : styles.segment
              }
              type="button"
              role="tab"
              aria-selected={connectionType === "group"}
              onClick={() => {
                setConnectionType("group");
                setSelectedConversationId(groupConnections[0]?.id || "");
                setIsMobileChatOpen(false);
              }}
            >
              Group
            </button>
          </div>
        </header>

        <div className={styles.connectionList}>
          {connectionsStatus === "loading" ? (
            <p className={styles.emptyState}>Loading connections...</p>
          ) : null}
          {connectionsError ? (
            <p className={styles.errorState}>{connectionsError}</p>
          ) : null}
          {connectionsStatus !== "loading" &&
          (connectionType === "direct"
            ? directConnections?.length === 0
            : groupConnections?.length === 0) ? (
            <p className={styles.emptyState}>
              {connectionType === "direct"
                ? "Create a direct connection to start chatting."
                : "Create a group to start chatting together."}
            </p>
          ) : null}

          {visibleConnections.map((connection) => (
            <button
              className={
                connection.id === selectedConversationId
                  ? styles.connectionItemActive
                  : styles.connectionItem
              }
              key={connection.id}
              onClick={() => handleSelectConnection(connection.id)}
              type="button"
            >
              <div className={styles.connectionAvatar} aria-hidden="true">
                {connection.name.charAt(0)}
              </div>
              <div className={styles.connectionCopy}>
                <div className={styles.connectionMeta}>
                  <strong>{connection.name}</strong>
                  <span>{formatConnectionTime(connection.time)}</span>
                </div>
                <p>{connection.detail}</p>
              </div>
              {connection.unread > 0 ? (
                <span className={styles.unread}>{connection.unread}</span>
              ) : null}
            </button>
          ))}
        </div>
      </section>

      <section className={styles.chatPane} aria-label="Chat window">
        <header className={styles.chatHeader}>
          <div className={styles.chatIdentity}>
            <button
              aria-label="Back to connections"
              className={styles.mobileBackButton}
              onClick={() => setIsMobileChatOpen(false)}
              type="button"
            >
              ←
            </button>
            <div className={styles.chatAvatar} aria-hidden="true">
              {selectedConnection?.name?.charAt(0) || "T"}
            </div>
            <div>
              <h2>{selectedConnection?.name || "Select a connection"}</h2>
            </div>
          </div>
          <div className={styles.chatStatus}>
            {selectedConnection?.type
              ? selectedConnection.type.charAt(0).toUpperCase() +
                selectedConnection.type.slice(1).toLowerCase()
              : connectionType === "direct"
                ? "Direct"
                : "Group"}
          </div>
        </header>

      <div className={styles.messageWindow}>
  {/* Scenario A: No active conversation highlighted in the sidebar */}
  {!selectedConnection ? (
    <p className={styles.emptyState}>Select a connection to view messages.</p>
  ) : selectedConnection.messages?.length === 0 ? (
    
    // Scenario B: Chat opened, but conversation thread is completely blank
    <p className={styles.emptyState}>No messages yet.</p>
  ) : (
    
    // Scenario C: Active conversation contains messages -> Render the full stream
    <>
      <div className={styles.dayDivider}>Messages</div>
      
      {selectedConnection.messages.map((message) => {
        // Safe, dynamic read receipt calculations
        const watermarks = selectedConnection.memberWatermarks || {};
        const otherWatermarks = selectedConnection.participantUserIds
          .filter((userId) => userId !== session?.user?.id)
          .map((userId) => watermarks[userId]);

        const isReadByEveryone = otherWatermarks.length > 0 &&
          otherWatermarks.every((lastReadMessageId) =>
            isMessageReadThrough(
              selectedConnection.messages,
              message.id,
              lastReadMessageId,
            ),
          );

        return (
          <div
            key={message.id}
            className={message.mine ? styles.messageRowMine : styles.messageRow}
          >
            <div className={message.mine ? styles.messageBubbleMine : styles.messageBubble}>
              <div className={styles.messageMeta}>
                <span>{message.author}</span>
                <time>
                  {message.time || formatMessageTime(message.createdAt)}
                </time>
              </div>
              <p>{message.body}</p>

              {/* Real-time checkmark representation rendered only for YOUR sent bubbles */}
              {message.mine && (
                <span className={isReadByEveryone ? styles.checkmarkBlue : styles.checkmarkGray}>
                  {"\u2713\u2713"}
                </span>
              )}
            </div>
          </div>
        );
      })}
    </>
  )}
</div>


        <form className={styles.composerPreview} onSubmit={handleMessageSubmit}>
          <input
            aria-label="Message"
            className={styles.messageInput}
            disabled={
              !isAuthenticated || !socket.connected || !selectedConversationId
            }
            onChange={(event) => setDraftMessage(event.target.value)}
            placeholder="Message"
            type="text"
            value={draftMessage}
          />
          <button
            type="submit"
            disabled={
              !draftMessage.trim() ||
              !isAuthenticated ||
              !socket.connected ||
              !selectedConversationId
            }
          >
            Send
          </button>
          {messageError ? (
            <p className={styles.composerError}>{messageError}</p>
          ) : null}
        </form>
      </section>
    </main>
  );
}
