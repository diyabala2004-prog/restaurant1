const API = '/api';
const money = n => '₹' + Number(n).toFixed(2);
async function request(url, options={}) {
  const res=await fetch(url,{...options,headers:{'Content-Type':'application/json',...(options.headers||{})}});
  const data=await res.json().catch(()=>({}));
  if(!res.ok) throw new Error(data.error||'Request failed');
  return data;
}
function getCart(){try{return JSON.parse(localStorage.getItem('sg_cart')||'[]')}catch{return []}}
function saveCart(cart){localStorage.setItem('sg_cart',JSON.stringify(cart))}
function cartCount(){return getCart().reduce((s,x)=>s+x.quantity,0)}
function addToCart(item){const cart=getCart(), found=cart.find(x=>x.id===item.id);if(found)found.quantity++;else cart.push({id:item.id,name:item.name,price:item.price,quantity:1,image_url:item.image_url});saveCart(cart);updateCartCount()}
function updateCartCount(){document.querySelectorAll('.cart-count').forEach(x=>x.textContent=cartCount())}
function showMessage(el,msg,type='danger'){if(el)el.innerHTML=`<div class="alert alert-${type}">${msg}</div>`}
async function loadNav(){
 const nav=document.getElementById('nav'); if(!nav)return;
 let user=null;try{user=(await request('/api/auth/me')).user}catch{}
 nav.innerHTML=`<nav class="navbar navbar-expand-lg navbar-dark"><div class="container"><a class="navbar-brand" href="/">🌿 SPICE GARDEN</a><button class="navbar-toggler" data-bs-toggle="collapse" data-bs-target="#navLinks"><span class="navbar-toggler-icon"></span></button><div class="collapse navbar-collapse" id="navLinks"><ul class="navbar-nav ms-auto align-items-lg-center"><li class="nav-item"><a class="nav-link" href="/">Home</a></li><li class="nav-item"><a class="nav-link" href="/menu.html">Menu</a></li><li class="nav-item"><a class="nav-link" href="/about.html">About Us</a></li><li class="nav-item"><a class="nav-link" href="/contact.html">Contact</a></li><li class="nav-item"><a class="nav-link" href="/cart.html">Cart (<span class="cart-count">${cartCount()}</span>)</a></li>${user?.role==='admin'?'<li class="nav-item"><a class="nav-link" href="/admin.html">Admin</a></li>':''}${user?`<li class="nav-item"><span class="nav-link">Hi, ${escapeHtml(user.name)}</span></li><li class="nav-item"><button id="logout-btn" class="btn btn-sm btn-outline-light ms-lg-2">Logout</button></li>`:'<li class="nav-item"><a class="nav-link" href="/login.html">Login</a></li>'}</ul></div></div></nav>`;
 document.getElementById('logout-btn')?.addEventListener('click',async()=>{try{await request('/api/auth/logout',{method:'POST'});location.href='/'}catch(e){alert(e.message)}});
}
function escapeHtml(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function loadFooter(){const f=document.getElementById('footer');if(f)f.innerHTML='<footer class="site-footer text-center"><div class="container">© 2026 Spice Garden. Made with care in Kerala.</div></footer>'}
document.addEventListener('DOMContentLoaded',()=>{loadNav();loadFooter()});