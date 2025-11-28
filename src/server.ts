// src/server.ts
import dotenv from "dotenv";
dotenv.config();

import express from "express";
import cors from "cors";
import path from "path";
import { pool } from "./database";

const app = express();
app.use(cors());
app.use(express.json());

const ADMIN_PASS = process.env.ADMIN_PASS ?? "12345";
const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;

// serve frontend estático
app.use(express.static(path.join(__dirname, "..", "public")));

// middleware admin simples
function requireAdmin(req: express.Request, res: express.Response, next: express.NextFunction) {
  const pass = (req.headers["x-admin-pass"] as string) || "";
  if (pass === ADMIN_PASS) return next();
  return res.status(401).json({ error: "Acesso administrativo negado" });
}

/* ---------------------------
   ROTAS PÚBLICAS (CLIENTE)
   --------------------------- */

// listar produtos (público)
app.get("/api/produtos", async (req, res) => {
  try {
    const r = await pool.query("SELECT id, nome, categoria, preco FROM produtos ORDER BY id");
    res.json(r.rows);
  } catch (err) {
    console.error("GET /api/produtos ->", err);
    res.status(500).json({ error: "Erro ao buscar produtos" });
  }
});

// listar clientes (rota pública, usada pelo frontend para lookup por email)
app.get("/api/clientes", async (req, res) => {
  try {
    const r = await pool.query("SELECT id, nome, telefone, email, endereco FROM clientes ORDER BY id");
    res.json(r.rows);
  } catch (err) {
    console.error("GET /api/clientes ->", err);
    res.status(500).json({ error: "Erro ao buscar clientes" });
  }
});

/**
 * POST /api/clientes
 * Find-or-create pelo email. Retorna 200 se já existia, 201 se criado.
 */
app.post("/api/clientes", async (req, res) => {
  try {
    const { nome, telefone, email, endereco } = req.body;
    if (!nome || !email) {
      return res.status(400).json({ error: "Nome e email são obrigatórios" });
    }

    const found = await pool.query(
      "SELECT id, nome, telefone, email, endereco FROM clientes WHERE email = $1",
      [email]
    );

    if ((found.rowCount ?? 0) > 0) {
      return res.status(200).json(found.rows[0]);
    }

    const r = await pool.query(
      `INSERT INTO clientes (nome, telefone, email, endereco)
       VALUES ($1,$2,$3,$4)
       RETURNING id, nome, telefone, email, endereco`,
      [nome, telefone || null, email || null, endereco || null]
    );
    return res.status(201).json(r.rows[0]);
  } catch (err: any) {
    console.error("POST /api/clientes ->", err);
    if (err.code === "23505") {
      return res.status(409).json({ error: "Email já cadastrado" });
    }
    res.status(500).json({ error: err.message || "Erro ao criar/obter cliente" });
  }
});

/*
  Criar pedido (público)
  Pedido criado com status 'aberto' (recebido).
*/
app.post("/api/pedidos", async (req, res) => {
  const client = await pool.connect();
  try {
    const { clienteId, idsProdutos } = req.body;
    await client.query("BEGIN");

    const clienteRes = await client.query(`SELECT id, nome FROM clientes WHERE id = $1`, [clienteId]);
    if (clienteRes.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "Cliente não encontrado" });
    }

    const itens: { produtoId: number; quantidade: number; preco: number }[] = [];
    let total = 0;
    for (const pid of idsProdutos) {
      const prodRes = await client.query(`SELECT id, nome, preco FROM produtos WHERE id = $1`, [pid]);
      if (prodRes.rowCount === 0) continue;
      const p = prodRes.rows[0];
      itens.push({ produtoId: p.id, quantidade: 1, preco: Number(p.preco) });
      total += Number(p.preco);
    }

    if (itens.length === 0) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "Nenhum produto válido informado" });
    }

    const pedidoRes = await client.query(
      `INSERT INTO pedidos (cliente_id, total, status)
       VALUES ($1, $2, 'aberto')
       RETURNING id, COALESCE(data_pedido, criado_em) AS criado_em, cliente_id`,
      [clienteId, total]
    );
    const pedidoId = pedidoRes.rows[0].id;

    for (const it of itens) {
      await client.query(
        `INSERT INTO pedido_itens (pedido_id, produto_id, quantidade, preco_unitario)
         VALUES ($1,$2,$3,$4)`,
        [pedidoId, it.produtoId, it.quantidade, it.preco]
      );
    }

    await client.query("COMMIT");
    return res.status(201).json({ id: pedidoId, total });
  } catch (err: any) {
    await client.query("ROLLBACK");
    console.error("POST /api/pedidos ->", err);
    res.status(500).json({ error: err.message || "Erro ao criar pedido" });
  } finally {
    client.release();
  }
});

/**
 * Cliente confirma pagamento:
 * - grava pagamento em pagamentos
 * - altera status do pedido PARA 'preparando' (pedido pago e em preparo)
 */
app.post("/api/pedidos/:id/confirm", async (req, res) => {
  const client = await pool.connect();
  try {
    const pedidoId = Number(req.params.id);
    const metodo = String(req.body.metodo || "").toLowerCase();
    if (!["pix", "debito", "credito"].includes(metodo)) {
      return res.status(400).json({ error: "Metodo inválido" });
    }

    await client.query("BEGIN");
    const pedidoRes = await client.query(`SELECT id, total, status FROM pedidos WHERE id = $1 FOR UPDATE`, [pedidoId]);
    if (pedidoRes.rowCount === 0) { await client.query("ROLLBACK"); return res.status(404).json({ error: "Pedido não encontrado" }); }
    const pedido = pedidoRes.rows[0];
    if (pedido.status === "pago" || pedido.status === "finalizado" || pedido.status === "preparando") {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "Pedido já pago ou em preparação" });
    }

    // grava pagamento (se quiser evitar duplicados, checa primeiro)
    const payCheck = await client.query(`SELECT id FROM pagamentos WHERE pedido_id = $1`, [pedidoId]);
    if ((payCheck.rowCount ?? 0) === 0) {
      await client.query(`INSERT INTO pagamentos (pedido_id, metodo, valor) VALUES ($1,$2,$3)`, [pedidoId, metodo, pedido.total]);
    }

    // seta preparando para cozinha
    await client.query(`UPDATE pedidos SET status = 'preparando' WHERE id = $1`, [pedidoId]);

    await client.query("COMMIT");
    return res.json({ ok: true });
  } catch (err: any) {
    await client.query("ROLLBACK");
    console.error("POST /api/pedidos/:id/confirm ->", err);
    res.status(500).json({ error: err.message || "Erro ao confirmar pagamento" });
  } finally {
    client.release();
  }
});

/* ---------------------------
   ROTAS ADMIN (com requireAdmin)
   --------------------------- */

// login admin simples
app.post("/api/admin/login", (req, res) => {
  const senha = String(req.body.senha || "");
  if (senha === ADMIN_PASS) return res.json({ ok: true });
  return res.status(401).json({ ok: false, error: "Senha inválida" });
});

// criar produto — ADMIN
app.post("/api/admin/produtos", requireAdmin, async (req, res) => {
  try {
    const { nome, categoria, preco } = req.body;
    const r = await pool.query(
      "INSERT INTO produtos (nome, categoria, preco) VALUES ($1, $2, $3) RETURNING id, nome, categoria, preco",
      [nome, categoria || null, preco]
    );
    res.status(201).json(r.rows[0]);
  } catch (err: any) {
    console.error("POST /api/admin/produtos ->", err);
    res.status(500).json({ error: err.message || "Erro ao criar produto" });
  }
});

// listar pedidos (ADMIN) — retorna criado_em com COALESCE
app.get("/api/admin/pedidos", requireAdmin, async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT p.id, p.total, p.status,
             COALESCE(p.data_pedido, p.criado_em) AS criado_em,
             c.nome as cliente
      FROM pedidos p
      JOIN clientes c ON c.id = p.cliente_id
      ORDER BY p.id
    `);
    res.json(r.rows);
  } catch (err) {
    console.error("GET /api/admin/pedidos ->", err);
    res.status(500).json({ error: "Erro ao listar pedidos" });
  }
});

// admin finaliza (apertar botão no admin -> pedido finalizado)
app.post("/api/admin/pedidos/:id/confirm", requireAdmin, async (req, res) => {
  const client = await pool.connect();
  try {
    const pedidoId = Number(req.params.id);
    const metodo = (req.body.metodo || "").toLowerCase();
    if (!["pix", "debito", "credito"].includes(metodo)) return res.status(400).json({ error: "Metodo inválido" });

    await client.query("BEGIN");
    const pedidoRes = await client.query(`SELECT id, total, status FROM pedidos WHERE id = $1 FOR UPDATE`, [pedidoId]);
    if (pedidoRes.rowCount === 0) { await client.query("ROLLBACK"); return res.status(404).json({ error: "Pedido não encontrado" }); }
    const pedido = pedidoRes.rows[0];

    // admin só finaliza pedidos que estejam em 'preparando' (ou em casos específicos, podes ajustar)
    if (pedido.status !== "preparando") {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "Pedido não está em preparo; só pedidos em 'preparando' podem ser finalizados" });
    }

    // insere pagamento se ainda não houver (evita duplicar)
    const payCheck = await client.query(`SELECT id FROM pagamentos WHERE pedido_id = $1`, [pedidoId]);
    if ((payCheck.rowCount ?? 0) === 0) {
      await client.query(`INSERT INTO pagamentos (pedido_id, metodo, valor) VALUES ($1, $2, $3)`, [pedidoId, metodo, pedido.total]);
    }

    await client.query(`UPDATE pedidos SET status = 'finalizado' WHERE id = $1`, [pedidoId]);

    await client.query("COMMIT");
    res.json({ ok: true });
  } catch (err: any) {
    await client.query("ROLLBACK");
    console.error("POST /api/admin/pedidos/:id/confirm ->", err);
    res.status(500).json({ error: err.message || "Erro ao confirmar pagamento" });
  } finally {
    client.release();
  }
});

// admin: listar clientes
app.get("/api/admin/clientes", requireAdmin, async (req, res) => {
  try {
    const r = await pool.query("SELECT id, nome, telefone, email, endereco FROM clientes ORDER BY id");
    res.json(r.rows);
  } catch (err) {
    console.error("GET /api/admin/clientes ->", err);
    res.status(500).json({ error: "Erro ao buscar clientes" });
  }
});

// relatório diário (ADMIN)
app.get("/api/admin/relatorios/diario/:data", requireAdmin, async (req, res) => {
  const dataISO = req.params.data; // YYYY-MM-DD
  const inicio = `${dataISO}T00:00:00Z`;
  const fim = `${dataISO}T23:59:59Z`;
  try {
    const r = await pool.query(`
      SELECT p.id, p.metodo, p.valor, p.criado_em, c.nome as cliente
      FROM pagamentos p
      JOIN pedidos ped ON ped.id = p.pedido_id
      JOIN clientes c ON c.id = ped.cliente_id
      WHERE p.criado_em BETWEEN $1 AND $2
      ORDER BY p.criado_em
    `, [inicio, fim]);
    res.json(r.rows);
  } catch (err) {
    console.error("GET /api/admin/relatorios/diario ->", err);
    res.status(500).json({ error: "Erro no relatório" });
  }
});

app.listen(PORT, () => console.log(`Servidor web rodando em http://localhost:${PORT}`));
