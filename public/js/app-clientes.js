async function fetchClientes(){
  const res = await fetch('/api/clientes'); // endpoint esperado
  const rows = await res.json();
  const tbody = document.querySelector('#tableClientes tbody');
  tbody.innerHTML = '';
  rows.forEach(r=>{
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${r.id}</td><td>${r.nome}</td><td>${r.telefone ?? ''}</td><td>${r.email ?? ''}</td>`;
    tbody.appendChild(tr);
  });
}
document.getElementById('btnAdd').addEventListener('click', async ()=>{
  const nome = document.getElementById('nome').value.trim();
  const telefone = document.getElementById('telefone').value.trim();
  const email = document.getElementById('email').value.trim();
  if(!nome){ alert('Informe o nome'); return; }
  await fetch('/api/clientes', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ nome, telefone, email })});
  document.getElementById('nome').value='';
  document.getElementById('telefone').value='';
  document.getElementById('email').value='';
  fetchClientes();
});
fetchClientes();
