CREATE TABLE chats (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  contact TEXT NOT NULL,
  created TEXT NOT NULL,
  seen_id INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  who TEXT NOT NULL CHECK (who IN ('customer', 'oval')),
  text TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX messages_chat ON messages(chat_id, id);
