document.addEventListener('DOMContentLoaded',async()=>{
 const root=document.getElementById('menu-items');
 try{
  const items=await request('/api/menu');
  const groups=['Starters','Main Course','Desserts','Drinks'];
  root.innerHTML=groups.map(group=>`<section><h2 class="category-title">${group}</h2><div class="row g-4">${items.filter(x=>x.category===group).map(x=>`<div class="col-sm-6 col-lg-4"><article class="food-card"><img src="${escapeHtml(x.image_url||'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=700&q=80')}" alt="${escapeHtml(x.name)}"><div class="card-body"><h3 class="h5">${escapeHtml(x.name)}</h3><p class="text-secondary">${escapeHtml(x.description)}</p><div class="d-flex justify-content-between align-items-center"><span class="price">${money(x.price)}</span><button class="btn btn-sm btn-warning add" data-id="${x.id}">Add to Cart</button></div></div></article></div>`).join('')}</div></section>`).join('');
  root.querySelectorAll('.add').forEach(btn=>btn.addEventListener('click',()=>{const item=items.find(x=>x.id===Number(btn.dataset.id));addToCart(item);btn.textContent='Added ✓';setTimeout(()=>btn.textContent='Add to Cart',900)}));
 }catch(e){root.innerHTML=`<div class="alert alert-danger">${escapeHtml(e.message)}</div>`}
});