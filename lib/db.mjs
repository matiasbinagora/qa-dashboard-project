import postgres from "postgres";

export function connect(target, env = process.env) {
  return postgres({
    host: target === "test" ? "127.0.0.1" : env.DAYMARK_DB_HOST || "127.0.0.1",
    port: target === "test" ? 55433 : Number(env.DAYMARK_DB_PORT ?? (env.DAYMARK_DB_HOST ? 5432 : 55432)),
    database: "daymark",
    username: "daymark",
    password: "local-demo",
    max: 4,
    idle_timeout: 5,
    connect_timeout: 4,
  });
}
