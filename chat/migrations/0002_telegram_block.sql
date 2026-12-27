ALTER TABLE chats ADD COLUMN blocked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE messages ADD COLUMN telegram_id INTEGER;
CREATE UNIQUE INDEX messages_telegram ON messages(telegram_id);
-- Which customer each Telegram alert was about, so a reply goes to the right chat.
CREATE TABLE alerts (
  telegram_id INTEGER PRIMARY KEY,
  chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE
);
