let itens = [];

async function loadSelects(){
  const c = await fetch('/api/clientes').then(r=>r.json());
  const p = await fetch('/api/produtos').then(r=>r.json());
  const clienteSelect = document.getElementById('clienteSelect');
  const produtoSelect = document.getElementById('produtoSelect');
  clienteSelect.innerHTML = c.map(x => `<option value="${x.id}">${x.nome}</option>`).join('');
  produtoSelect.innerHTML = p.map(x => `<option value="${x.id}" data-preco="${x.preco}">${x.nome} - R$${Number(x.preco).toFixed(2)}</option>`).join('');
}
function renderItens(){
  const ul = document.getElementById('itensList');
  ul.innerHTML = itens.map((it, idx)=>`<li>${it.nome} x${it.quantidade} <button data-i="${idx}" class="rm">Rem</button></li>`).join('');
  document.querySelectorAll('.rm').forEach(b=>b.onclick = e=>{ itens.splice(+e.target.dataset.i,1); renderItens(); });
}

document.getElementById('btnAddItem').addEventListener('click', async ()=>{
  const produtoSel = document.getElementById('produtoSelect');
  const prodId = +produtoSel.value;
  const nome = produtoSel.options[produtoSel.selectedIndex].text.split(' - ')[0];
  const quantidade = Math.max(1, parseInt(document.getElementById('quantidade').value)||1);
  const preco = parseFloat(produtoSel.options[produtoSel.selectedIndex].dataset.preco);
  itens.push({ productId: prodId, nome, quantidade, preco });
  renderItens();
});

document.getElementById('btnCreate').addEventListener('click', async ()=>{
  const clienteId = parseInt(document.getElementById('clienteSelect').value);
  if(!clienteId){ alert('Escolha um cliente'); return; }
  if(itens.length===0){ alert('Adicione ao menos um item'); return; }
  // envia pedido (simplificado: cada item tem productId e quantity)
  const payload = { customerId: clienteId, items: itens.map(i=>({ productId: i.productId, quantity: i.quantidade })) };
  await fetch('/api/pedidos', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(payload) });
  itens = [];
  renderItens();
  loadPedidos();
});

async function loadPedidos(){
  const res = await fetch('/api/pedidos');
  const rows = await res.json();
  const tbody = document.querySelector('#tablePedidos tbody');
  tbody.innerHTML = '';
  for(const row of rows){
    const produtos = row.items ? row.items.map(it=>`${it.nome} (x${it.quantidade})`).join(', ') : row.produtos || '';
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${row.id}</td><td>${row.cliente}</td><td>${produtos}</td><td>R$${Number(row.total).toFixed(2)}</td><td>${row.status}</td>
      <td class="actions">
        ${row.status==='aberto' ? `<button data-id="${row.id}" class="confirm">Confirmar</button>` : ''}
      </td>`;
    tbody.appendChild(tr);
  }
  document.querySelectorAll('.confirm').forEach(b=>{
    b.onclick = async ()=>{ const id = +b.dataset.id; await fetch(`/api/pedidos/${id}/confirm`, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ metodo: 'pix' }) }); loadPedidos(); };
  });
}

loadSelects().then(()=>{ loadPedidos(); });
