import { connection } from "next/server";
import { getTasks } from "./actions";
import Board from "./board";

export default async function Page() {
  await connection();
  return <Board initial={await getTasks()} />;
}
