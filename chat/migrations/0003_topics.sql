-- Each customer's own thread in Telegram.
ALTER TABLE chats ADD COLUMN topic_id INTEGER;
CREATE UNIQUE INDEX chats_topic ON chats(topic_id);
