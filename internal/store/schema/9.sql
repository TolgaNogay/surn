CREATE TABLE notification_channel (
 channel TEXT PRIMARY KEY,
 sealed BLOB NOT NULL,
 events TEXT NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE TABLE notification_delivery (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 channel TEXT NOT NULL REFERENCES notification_channel(channel) ON DELETE CASCADE,
 revision INTEGER NOT NULL,
 event TEXT NOT NULL,
 detail TEXT NOT NULL,
 created INTEGER NOT NULL DEFAULT (unixepoch()),
 state TEXT NOT NULL DEFAULT 'queued'
) STRICT;
CREATE INDEX pending_delivery ON notification_delivery(state,id);
CREATE TRIGGER notify_deployment AFTER UPDATE OF status ON deployment
WHEN NEW.status IN ('live','failed','cancelled') AND NEW.status<>OLD.status
BEGIN
 INSERT INTO notification_delivery(channel,revision,event,detail)
 SELECT c.channel,c.revision,NEW.status,p.name||' / '||e.name||' / '||a.name||' #'||NEW.id||' '||NEW.problem
 FROM notification_channel c JOIN app a ON a.id=NEW.app_id JOIN environment e ON e.id=a.environment_id
 JOIN project p ON p.id=e.project_id WHERE NEW.status IN (SELECT value FROM json_each(c.events));
END;
CREATE TRIGGER limit_deliveries AFTER INSERT ON notification_delivery
BEGIN
 DELETE FROM notification_delivery WHERE id<=NEW.id-1000 AND state<>'queued';
END;
