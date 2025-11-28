// src/index.ts
import { pool } from "./database";
import * as readline from "readline";
import { stdin as input, stdout as output } from "process";

/* função perguntar - igual a sua */
function perguntar(pergunta: string): Promise<string> {
  const rl = readline.createInterface({ input, output });
  return new Promise(resolve => {
    rl.question(pergunta, answer => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

/* CLIENTES */
export async function cadastrarClienteDB(nome: string, telefone?: string, email?: string) {
  const query = `INSERT INTO clientes (nome, telefone, email) VALUES ($1, $2, $3) RETURNING id, nome`;
  const values = [nome, telefone || null, email || null];
  const res = await pool.query(query, values);
  console.log(`Cliente ${res.rows[0].nome} cadastrado com id ${res.rows[0].id}`);
}

export async function listarClientesDB() {
  const res = await pool.query(`SELECT id, nome, telefone, email FROM clientes ORDER BY id`);
  if (res.rowCount === 0) {
    console.log("Nenhum cliente cadastrado.");
    return;
  }
  console.log("=== Clientes ===");
  res.rows.forEach((r: any) => {
    console.log(`${r.id}: ${r.nome} | ${r.telefone ?? ""} | ${r.email ?? ""}`);
  });
}

/* PRODUTOS */
export async function cadastrarProdutoDB(nome: string, categoria: string, preco: number) {
  const q = `INSERT INTO produtos (nome, categoria, preco) VALUES ($1, $2, $3) RETURNING id, nome`;
  const r = await pool.query(q, [nome, categoria || null, preco]);
  console.log(`Produto ${r.rows[0].nome} cadastrado com id ${r.rows[0].id}`);
}

export async function listarProdutosDB() {
  const res = await pool.query(`SELECT id, nome, categoria, preco FROM produtos ORDER BY id`);
  if (res.rowCount === 0) {
    console.log("Nenhum produto cadastrado.");
    return;
  }
  console.log("=== Produtos ===");
  res.rows.forEach((r: any) => {
    console.log(`${r.id}: ${r.nome} | ${r.categoria ?? ""} | R$${Number(r.preco).toFixed(2)}`);
  });
}

/* PEDIDOS */
export async function registrarPedidoDB(clienteId: number, idsProdutos: number[]) {
  // vamos criar o pedido e os itens em transação
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // checa cliente
    const clienteRes = await client.query(`SELECT id, nome FROM clientes WHERE id = $1`, [clienteId]);
    if (clienteRes.rowCount === 0) {
      console.log("Cliente não encontrado!");
      await client.query("ROLLBACK");
      return;
    }
    const clienteNome = clienteRes.rows[0].nome;

    // criar pedido com data_pedido = now()
    const pedidoRes = await client.query(
      `INSERT INTO pedidos (cliente_id, total, status, data_pedido) VALUES ($1, $2, 'aberto', now()) RETURNING id`,
      [clienteId, 0]
    );
    const pedidoId = pedidoRes.rows[0].id;

    // montar itens e calcular total
    const itens: {produtoId:number, quantidade:number, preco:number}[] = [];
    let total = 0;
    for (const pid of idsProdutos) {
      const prodRes = await client.query(`SELECT id, nome, preco FROM produtos WHERE id = $1`, [pid]);
      if (prodRes.rowCount === 0) {
        console.log(`Produto com id ${pid} não encontrado — será ignorado.`);
        continue;
      }
      const p = prodRes.rows[0];
      itens.push({ produtoId: p.id, quantidade: 1, preco: Number(p.preco) });
      // insere item no pedido
      await client.query(
        `INSERT INTO pedido_itens (pedido_id, produto_id, quantidade, preco_unitario) VALUES ($1, $2, $3, $4)`,
        [pedidoId, p.id, 1, Number(p.preco)]
      );
      total += Number(p.preco) * 1;
    }

    if (itens.length === 0) {
      console.log("Nenhum produto válido informado. Pedido cancelado.");
      await client.query("ROLLBACK");
      return;
    }

    // atualiza total do pedido
    await client.query(`UPDATE pedidos SET total = $1 WHERE id = $2`, [total, pedidoId]);

    await client.query("COMMIT");
    console.log(`Pedido ${pedidoId} do cliente ${clienteNome} registrado com sucesso! Total: R$${total.toFixed(2)}`);
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Erro ao registrar pedido:", (err as Error).message);
  } finally {
    client.release();
  }
}

export async function listarPedidosDB() {
  // lista pedidos (usa data_pedido, que é o nome da sua coluna)
  try {
    const res = await pool.query(`
      SELECT p.id, p.total, p.status, to_char(p.data_pedido, 'YYYY-MM-DD HH24:MI:SS') AS data_pedido, c.nome as cliente
      FROM pedidos p
      JOIN clientes c ON c.id = p.cliente_id
      ORDER BY p.id
    `);
    if (res.rowCount === 0) {
      console.log("Nenhum pedido registrado.");
      return;
    }
    console.log("=== Pedidos ===");
    for (const row of res.rows) {
      // buscar itens
      const itens = await pool.query(`
        SELECT pi.quantidade, pi.preco_unitario, pr.nome
        FROM pedido_itens pi
        JOIN produtos pr ON pr.id = pi.produto_id
        WHERE pi.pedido_id = $1
      `, [row.id]);
      const produtosFormatados = itens.rows.map((it:any) => `${it.nome} (x${it.quantidade})`).join(", ");
      console.log(`${row.id}: ${row.cliente} | ${produtosFormatados} | R$${Number(row.total).toFixed(2)} | ${row.status} | ${row.data_pedido}`);
    }
  } catch (err:any) {
    console.error("Erro ao listar pedidos:", err.message || err);
  }
}

/* CONFIRMAR / PAGAMENTO */
export async function confirmarPedidoFluxoDB(pedidoId: number) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // checar pedido
    const pedidoRes = await client.query(`SELECT id, total, status FROM pedidos WHERE id = $1`, [pedidoId]);
    if (pedidoRes.rowCount === 0) {
      console.log("Pedido não encontrado.");
      await client.query("ROLLBACK");
      return;
    }
    const pedido = pedidoRes.rows[0];
    if (pedido.status === "pago") {
      console.log("Pedido já foi pago anteriormente.");
      await client.query("ROLLBACK");
      return;
    }

    // perguntar forma de pagamento
    let metodo = await perguntar("Forma de pagamento (debito/credito/pix): ");
    metodo = metodo.toLowerCase().trim();
    if (!["debito", "credito", "pix"].includes(metodo)) {
      console.log("Forma de pagamento inválida. Use 'debito', 'credito' ou 'pix'. Operação cancelada.");
      await client.query("ROLLBACK");
      return;
    }

    // gravar pagamento
    await client.query(
      `INSERT INTO pagamentos (pedido_id, metodo, valor) VALUES ($1, $2, $3)`,
      [pedidoId, metodo, pedido.total]
    );

    // atualizar status do pedido
    await client.query(`UPDATE pedidos SET status = 'pago' WHERE id = $1`, [pedidoId]);

    await client.query("COMMIT");

    // gerar recibo no terminal (busca cliente e itens)
    const pedidoFull = await pool.query(`
      SELECT p.id, p.total, p.data_pedido, c.nome as cliente
      FROM pedidos p JOIN clientes c ON c.id = p.cliente_id WHERE p.id = $1
    `, [pedidoId]);
    const clienteNome = pedidoFull.rows[0].cliente;
    const itensRes = await pool.query(`
      SELECT pr.nome, pi.quantidade, pi.preco_unitario
      FROM pedido_itens pi JOIN produtos pr ON pr.id = pi.produto_id
      WHERE pi.pedido_id = $1
    `, [pedidoId]);

    console.log("\n===== RECIBO =====");
    console.log(`Pedido: ${pedidoId}`);
    console.log(`Cliente: ${clienteNome}`);
    console.log(`Produtos: ${itensRes.rows.map((r:any)=>`${r.nome} (x${r.quantidade})`).join(", ")}`);
    console.log(`Valor: R$${Number(pedido.total).toFixed(2)}`);
    console.log(`Pagamento: ${metodo.toUpperCase()}`);
    console.log(`Data: ${new Date().toISOString()}`);
    console.log("Pagamento recebido. Obrigado!");
    console.log("==================\n");

    console.log("Pedido confirmado, pago e gravado no histórico de pagamentos.");
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Erro ao confirmar pagamento:", (err as Error).message);
  } finally {
    client.release();
  }
}

/* RELATÓRIOS (EXEMPLOS SIMPLES) */
export async function relatorioVendasDiario(dataISO: string) {
  // dataISO: '2025-11-09' por exemplo
  const inicio = `${dataISO}T00:00:00Z`;
  const fim = `${dataISO}T23:59:59Z`;
  const res = await pool.query(`
    SELECT p.id, p.metodo, p.valor, p.criado_em, c.nome as cliente
    FROM pagamentos p
    JOIN pedidos ped ON ped.id = p.pedido_id
    JOIN clientes c ON c.id = ped.cliente_id
    WHERE p.criado_em BETWEEN $1 AND $2
    ORDER BY p.criado_em
  `, [inicio, fim]);
  return res.rows; // você pode imprimir ou retornar ao usuário
}

export async function relatorioVendasMensal(anoMes: string) {
  // anoMes: '2025-11' -> filtra por começo e fim do mês
  const res = await pool.query(`
    SELECT p.id, p.metodo, p.valor, p.criado_em, c.nome as cliente
    FROM pagamentos p
    JOIN pedidos ped ON ped.id = p.pedido_id
    JOIN clientes c ON c.id = ped.cliente_id
    WHERE to_char(p.criado_em, 'YYYY-MM') = $1
    ORDER BY p.criado_em
  `, [anoMes]);
  return res.rows;
}

/* MAIN (menu semelhante ao seu, chamando as novas funções) */
async function main() {
  let opcao = "";
  do {
    console.log("\n=== SISTEMA DE PIZZARIA (DB) ===");
    console.log("1 - Cadastrar Cliente");
    console.log("2 - Listar Clientes");
    console.log("3 - Cadastrar Produto");
    console.log("4 - Listar Produtos");
    console.log("5 - Registrar Pedido");
    console.log("6 - Listar Pedidos");
    console.log("7 - Confirmar / Pagar Pedido (gera recibo)");
    console.log("8 - Relatório de Vendas Diário");
    console.log("9 - Relatório de Vendas Mensal");
    console.log("0 - Sair");

    opcao = await perguntar("Escolha uma opção: ");

    switch (opcao) {
      case "1": {
        const nome = await perguntar("Nome do cliente: ");
        const telefone = await perguntar("Telefone: ");
        const email = await perguntar("Email: ");
        await cadastrarClienteDB(nome, telefone, email);
        break;
      }
      case "2":
        await listarClientesDB();
        break;
      case "3": {
        const nomeProduto = await perguntar("Nome do produto: ");
        const categoria = await perguntar("Categoria (pizza/bebida/sobremesa): ");
        const precoStr = await perguntar("Preço: R$");
        // aceita vírgula ou ponto
        const preco = Number(precoStr.replace(",", "."));
        if (isNaN(preco)) {
          console.log("Preço inválido. Operação cancelada.");
        } else {
          await cadastrarProdutoDB(nomeProduto, categoria, preco);
        }
        break;
      }
      case "4":
        await listarProdutosDB();
        break;
      case "5": {
        await listarClientesDB();
        const idClienteStr = await perguntar("ID do cliente: ");
        const idCliente = parseInt(idClienteStr);
        if (isNaN(idCliente)) { console.log("ID de cliente inválido."); break; }
        await listarProdutosDB();
        const idsStr = await perguntar("IDs dos produtos (separados por vírgula): ");
        const idsProdutos = idsStr.split(",").map(id => parseInt(id.trim())).filter(n => !isNaN(n));
        if (idsProdutos.length === 0) { console.log("Nenhum produto válido informado."); break; }
        await registrarPedidoDB(idCliente, idsProdutos);
        break;
      }
      case "6":
        await listarPedidosDB();
        break;
      case "7": {
        await listarPedidosDB();
        const idPedidoStr = await perguntar("ID do pedido a confirmar: ");
        const idPedido = parseInt(idPedidoStr);
        if (isNaN(idPedido)) { console.log("ID de pedido inválido."); break; }
        await confirmarPedidoFluxoDB(idPedido);
        break;
      }
      case "8": {
        const dataISO = await perguntar("Data (YYYY-MM-DD): ");
        const rows = await relatorioVendasDiario(dataISO);
        console.log("=== Vendas do dia ===");
        console.table(rows);
        break;
      }
      case "9": {
        const anoMes = await perguntar("Ano-mês (YYYY-MM): ");
        const rows = await relatorioVendasMensal(anoMes);
        console.log("=== Vendas do mês ===");
        console.table(rows);
        break;
      }
      case "0":
        console.log("Saindo do sistema...");
        break;
      default:
        console.log("Opção inválida!");
    }
  } while (opcao !== "0");

  // quando sair, fecha o pool para encerrar o processo
  await pool.end();
}

main().catch(err => { console.error(err); pool.end(); });
