async function fetchProdutos(){
  const res = await fetch('/api/produtos');
  const rows = await res.json();
  const tbody = document.querySelector('#tableProdutos tbody');
  tbody.innerHTML = '';
  rows.forEach(r=>{
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${r.id}</td><td>${r.nome}</td><td>${r.categoria ?? ''}</td><td>R$${Number(r.preco).toFixed(2)}</td>`;
    tbody.appendChild(tr);
  });
}
document.getElementById('btnAdd').addEventListener('click', async ()=>{
  const nome = document.getElementById('nome').value.trim();
  const categoria = document.getElementById('categoria').value;
  const preco = parseFloat(document.getElementById('preco').value);
  if(!nome || isNaN(preco)){ alert('Nome e preço são obrigatórios'); return;}
  await fetch('/api/produtos', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ nome, categoria, preco })});
  document.getElementById('nome').value='';
  document.getElementById('preco').value='';
  fetchProdutos();
});
fetchProdutos();
