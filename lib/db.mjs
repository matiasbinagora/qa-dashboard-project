import postgres from "postgres";

export function connect(target) {
  return postgres({
    host: "127.0.0.1",
    port: target === "test" ? 55433 : 55432,
    database: "daymark",
    username: "daymark",
    password: "local-demo",
    max: 4,
    idle_timeout: 5,
    connect_timeout: 4,
  });
}
