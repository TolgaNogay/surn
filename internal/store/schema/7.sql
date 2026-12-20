CREATE TABLE domain_route (
    app_id INTEGER NOT NULL REFERENCES app(id) ON DELETE CASCADE,
    host TEXT NOT NULL UNIQUE,
    http_only INTEGER NOT NULL DEFAULT 0,
    port INTEGER NOT NULL DEFAULT 0,
    path TEXT NOT NULL DEFAULT '',
    no_index INTEGER NOT NULL DEFAULT 0,
    redirect INTEGER NOT NULL DEFAULT 0,
    permanent INTEGER NOT NULL DEFAULT 0
);

INSERT INTO domain_route(app_id,host) SELECT id,domain FROM app WHERE domain <> '';

-- Keep clients using the single-domain app API in sync.
CREATE TRIGGER initial_domain AFTER INSERT ON app WHEN NEW.domain <> '' BEGIN
    INSERT INTO domain_route(app_id,host) VALUES(NEW.id,NEW.domain);
END;
CREATE TRIGGER change_domain AFTER UPDATE OF domain ON app WHEN OLD.domain <> NEW.domain BEGIN
    DELETE FROM domain_route WHERE app_id=NEW.id AND host=OLD.domain;
    INSERT INTO domain_route(app_id,host) SELECT NEW.id,NEW.domain WHERE NEW.domain <> '';
    DELETE FROM domain_route WHERE app_id=NEW.id AND NEW.domain='';
END;
