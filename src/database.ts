import { Pool } from "pg";

export const pool = new Pool({
  user: "aluno",
  host: "localhost",
  database: "db_profedu",
  password: "102030",
  port: 5432,
});
