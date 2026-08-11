"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import styles from "./page.module.css";

export default function CreateConnectionsPage() {
  const { status: sessionStatus } = useSession();
  const [connectionType, setConnectionType] = useState("direct");
  const [query, setQuery] = useState("");
  const [users, setUsers] = useState([]);
  const [selectedUsers, setSelectedUsers] = useState([]);
  const [groupName, setGroupName] = useState("");
  const [searchStatus, setSearchStatus] = useState("idle");
  const [creatingUserId, setCreatingUserId] = useState("");
  const [isCreatingGroup, setIsCreatingGroup] = useState(false);
  const [createdConversation, setCreatedConversation] = useState(null);
  const [error, setError] = useState("");
  const isAuthenticated = sessionStatus === "authenticated";
  const selectedUserIds = selectedUsers.map((user) => user.id);

  useEffect(() => {
    if (sessionStatus === "loading") {
      return;
    }

    if (!isAuthenticated) {
      queueMicrotask(() => {
        setUsers([]);
        setSearchStatus("idle");
      });
      return;
    }

    const controller = new AbortController();
    const search = setTimeout(async () => {
      setSearchStatus("loading");
      setError("");

      try {
        const params = new URLSearchParams();

        if (query.trim()) {
          params.set("q", query.trim());
        }

        const response = await fetch(`/api/users?${params.toString()}`, {
          signal: controller.signal,
        });
        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "Unable to search users");
        }

        setUsers(data.users || []);
        setSearchStatus("ready");
      } catch (searchError) {
        if (searchError.name === "AbortError") {
          return;
        }

        setSearchStatus("error");
        setError(searchError instanceof Error ? searchError.message : "Unable to search users");
      }
    }, 220);

    return () => {
      controller.abort();
      clearTimeout(search);
    };
  }, [isAuthenticated, query, sessionStatus]);

  async function handleCreateConnection(userId) {
    setCreatingUserId(userId);
    setCreatedConversation(null);
    setError("");

    try {
      const response = await fetch("/api/connections", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ participantId: userId }),
      });
      const conversation = await response.json();

      if (!response.ok) {
        throw new Error(conversation.error || "Unable to create connection");
      }

      setCreatedConversation(conversation);
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Unable to create connection");
    } finally {
      setCreatingUserId("");
    }
  }

  function handleToggleSelectedUser(user) {
    setCreatedConversation(null);
    setError("");
    setSelectedUsers((currentUsers) => {
      if (currentUsers.some((selectedUser) => selectedUser.id === user.id)) {
        return currentUsers.filter((selectedUser) => selectedUser.id !== user.id);
      }

      return [...currentUsers, user];
    });
  }

  async function handleCreateGroup(event) {
    event.preventDefault();

    setIsCreatingGroup(true);
    setCreatedConversation(null);
    setError("");

    try {
      const response = await fetch("/api/connections", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          type: "GROUP",
          name: groupName,
          participantIds: selectedUserIds,
        }),
      });
      const conversation = await response.json();

      if (!response.ok) {
        throw new Error(conversation.error || "Unable to create group");
      }

      setCreatedConversation(conversation);
      setGroupName("");
      setSelectedUsers([]);
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Unable to create group");
    } finally {
      setIsCreatingGroup(false);
    }
  }

  return (
    <main className={styles.page}>
      <section className={styles.shell} aria-label="Create connection">
        <header className={styles.header}>
          <div>
            <p className={styles.eyebrow}>Connections</p>
            <h1>Create {connectionType === "direct" ? "connection" : "group"}</h1>
          </div>
          {isAuthenticated ? (
            <Link className={styles.backLink} href="/Connections">
              Inbox
            </Link>
          ) : (
            <Link className={styles.backLink} href="/">
              Sign up
            </Link>
          )}
        </header>

        <div
          className={styles.segmentedControl}
          role="tablist"
          aria-label="Connection type"
        >
          <button
            className={
              connectionType === "direct" ? styles.segmentActive : styles.segment
            }
            type="button"
            role="tab"
            aria-selected={connectionType === "direct"}
            onClick={() => {
              setConnectionType("direct");
              setCreatedConversation(null);
              setError("");
            }}
          >
            Direct
          </button>
          <button
            className={
              connectionType === "group" ? styles.segmentActive : styles.segment
            }
            type="button"
            role="tab"
            aria-selected={connectionType === "group"}
            onClick={() => {
              setConnectionType("group");
              setCreatedConversation(null);
              setError("");
            }}
          >
            Group
          </button>
        </div>

        {connectionType === "group" ? (
          <form className={styles.groupForm} onSubmit={handleCreateGroup}>
            <input
              aria-label="Group name"
              disabled={!isAuthenticated || isCreatingGroup}
              onChange={(event) => setGroupName(event.target.value)}
              placeholder="Group name"
              type="text"
              value={groupName}
            />
            <button
              disabled={
                !isAuthenticated ||
                isCreatingGroup ||
                !groupName.trim() ||
                selectedUsers.length < 2
              }
              type="submit"
            >
              {isCreatingGroup ? "Creating" : "Create group"}
            </button>
          </form>
        ) : null}

        {connectionType === "group" && selectedUsers.length > 0 ? (
          <div className={styles.selectedUsers} aria-label="Selected users">
            {selectedUsers.map((user) => (
              <button
                key={user.id}
                onClick={() => handleToggleSelectedUser(user)}
                type="button"
              >
                {user.name || user.email || "User"}
              </button>
            ))}
          </div>
        ) : null}

        <div className={styles.searchBar}>
          <input
            aria-label="Search users"
            disabled={!isAuthenticated}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by name or email"
            type="search"
            value={query}
          />
        </div>

        {sessionStatus !== "loading" && !isAuthenticated ? (
          <p className={styles.notice}>Sign in to search users.</p>
        ) : null}
        {error ? <p className={styles.error}>{error}</p> : null}
            {createdConversation ? (
          <div className={styles.success}>
            <strong>{createdConversation.name}</strong>
            <span>{createdConversation.type === "group" ? "Group ready." : "Connection ready."}</span>
          </div>
        ) : null}

        <div className={styles.results}>
          {searchStatus === "loading" ? <p className={styles.notice}>Searching users...</p> : null}
          {searchStatus !== "loading" && isAuthenticated && users.length === 0 ? (
            <p className={styles.notice}>No users found.</p>
          ) : null}
          {users.map((user) => (
            <article className={styles.userRow} key={user.id}>
              <div className={styles.avatar} aria-hidden="true">
                {user.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={user.image} alt="" />
                ) : (
                  (user.name || user.email || "U").charAt(0).toUpperCase()
                )}
              </div>
              <div className={styles.userCopy}>
                <strong>{user.name || "Unnamed user"}</strong>
                <span>{user.email || user.id}</span>
              </div>
              <button
                disabled={
                  connectionType === "direct" && creatingUserId === user.id
                }
                onClick={() => {
                  if (connectionType === "group") {
                    handleToggleSelectedUser(user);
                    return;
                  }

                  handleCreateConnection(user.id);
                }}
                type="button"
              >
                {connectionType === "group"
                  ? selectedUserIds.includes(user.id)
                    ? "Selected"
                    : "Add"
                  : creatingUserId === user.id
                    ? "Creating"
                    : "Connect"}
              </button>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}
