const express = require('express');
const mysql = require('mysql2/promise');
const crypto = require('crypto');
const { hashPassword, verifyPassword, sha256 } = require('./security');

const app = express();
const PORT = Number(process.env.PORT || 3000);

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'restaurant',
  waitForConnections: true,
  connectionLimit: 10,
  decimalNumbers: true,
  ssl: process.env.DB_HOST && process.env.DB_HOST !== 'localhost'
    ? { minVersion: 'TLSv1.2', rejectUnauthorized: true }
    : undefined,
  allowPublicKeyRetrieval: true
});

app.use(express.json());
app.use(express.static('public'));

const cookieSecure = process.env.NODE_ENV === 'production';
function setCookie(res, token) {
  res.cookie('sg_session', token, {
    httpOnly: true, sameSite: 'lax', secure: cookieSecure,
    maxAge: 7 * 24 * 60 * 60 * 1000, path: '/'
  });
}
function clearCookie(res) {
  res.clearCookie('sg_session', { httpOnly: true, sameSite: 'lax', secure: cookieSecure, path: '/' });
}
async function auth(req, res, next) {
  try {
    const token = req.headers.cookie?.split(';').map(x => x.trim()).find(x => x.startsWith('sg_session='))?.slice(11);
    if (!token) return res.status(401).json({ error: 'Please log in first.' });
    const [rows] = await pool.execute(
      `SELECT u.id,u.name,u.email,u.phone,u.role FROM sessions s JOIN users u ON u.id=s.user_id
       WHERE s.token_hash=? AND s.expires_at > NOW()`, [sha256(decodeURIComponent(token))]
    );
    if (!rows.length) return res.status(401).json({ error: 'Session expired. Please log in again.' });
    req.user = rows[0]; next();
  } catch (e) { next(e); }
}
function adminOnly(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Admin access only.' });
  next();
}
const clean = value => String(value ?? '').trim();

app.get('/api/health', (req, res) => res.json({ ok: true }));
app.get('/api/menu', async (req, res, next) => {
  try {
    const [rows] = await pool.execute('SELECT id,name,description,price,category,image_url FROM products WHERE active=1 ORDER BY category,id');
    res.json(rows);
  } catch (e) { next(e); }
});
app.post('/api/auth/register', async (req, res, next) => {
  try {
    const name=clean(req.body.name), email=clean(req.body.email).toLowerCase(), phone=clean(req.body.phone), password=String(req.body.password || '');
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^[0-9+()\-\s]{8,18}$/.test(phone) || password.length < 8)
      return res.status(400).json({ error: 'Enter a valid name, email, phone number and password (at least 8 characters).' });
    const [exists] = await pool.execute('SELECT id FROM users WHERE email=?', [email]);
    if (exists.length) return res.status(409).json({ error: 'This email is already registered.' });
    const password_hash = await hashPassword(password);
    const [result] = await pool.execute('INSERT INTO users(name,email,phone,password_hash,role) VALUES(?,?,?,?,?)',
      [name,email,phone,password_hash,'customer']);
    await createSession(result.insertId, res);
    res.status(201).json({ message: 'Registration successful.', user: { id: result.insertId, name, email, phone, role: 'customer' } });
  } catch (e) { next(e); }
});
async function createSession(userId, res) {
  const token = crypto.randomBytes(32).toString('hex');
  await pool.execute('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,DATE_ADD(NOW(), INTERVAL 7 DAY))',
    [sha256(token), userId]);
  setCookie(res, token);
}
app.post('/api/auth/login', async (req, res, next) => {
  try {
    const email=clean(req.body.email).toLowerCase(), password=String(req.body.password || '');
    const [rows] = await pool.execute('SELECT id,name,email,phone,password_hash,role FROM users WHERE email=?', [email]);
    if (!rows.length || !(await verifyPassword(password, rows[0].password_hash)))
      return res.status(401).json({ error: 'Incorrect email or password.' });
    await createSession(rows[0].id, res);
    const { password_hash, ...user } = rows[0];
    res.json({ message: 'Login successful.', user });
  } catch (e) { next(e); }
});
app.get('/api/auth/me', auth, (req,res) => res.json({ user: req.user }));
app.post('/api/auth/logout', auth, async (req,res,next) => {
  try {
    const token = req.headers.cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith('sg_session='))?.slice(11);
    if (token) await pool.execute('DELETE FROM sessions WHERE token_hash=?',[sha256(decodeURIComponent(token))]);
    clearCookie(res); res.json({ message: 'Logged out.' });
  } catch(e) { next(e); }
});
app.post('/api/orders', auth, async (req,res,next) => {
  const conn = await pool.getConnection();
  try {
    const address=clean(req.body.address), phone=clean(req.body.phone), items=Array.isArray(req.body.items)?req.body.items:[];
    if (!address || !/^[0-9+()\-\s]{8,18}$/.test(phone) || !items.length)
      return res.status(400).json({ error: 'Enter delivery address and valid phone number, and add items to your cart.' });
    await conn.beginTransaction();
    let total=0, validated=[];
    for (const item of items) {
      const id=Number(item.id), quantity=Number(item.quantity);
      if (!Number.isInteger(id) || !Number.isInteger(quantity) || quantity<1 || quantity>50) throw new Error('Invalid cart item.');
      const [rows]=await conn.execute('SELECT id,name,price FROM products WHERE id=? AND active=1',[id]);
      if (!rows.length) throw new Error('One of the selected items is unavailable.');
      total += rows[0].price*quantity; validated.push({...rows[0],quantity});
    }
    const [order]=await conn.execute('INSERT INTO orders(user_id,customer_name,phone,address,total,status) VALUES(?,?,?,?,?,?)',
      [req.user.id,req.user.name,phone,address,total,'Pending']);
    for (const item of validated) await conn.execute(
      'INSERT INTO order_items(order_id,product_id,item_name,unit_price,quantity) VALUES(?,?,?,?,?)',
      [order.insertId,item.id,item.name,item.price,item.quantity]);
    await conn.commit(); res.status(201).json({ message:'Order placed successfully.', orderId:order.insertId, total });
  } catch(e) { await conn.rollback(); res.status(400).json({error:e.message}); }
  finally { conn.release(); }
});
app.get('/api/orders/mine', auth, async (req,res,next) => {
  try {
    const [rows]=await pool.execute('SELECT id,total,status,created_at FROM orders WHERE user_id=? ORDER BY id DESC',[req.user.id]);
    res.json(rows);
  } catch(e) { next(e); }
});
app.get('/api/admin/orders', auth, adminOnly, async (req,res,next) => {
  try {
    const [rows]=await pool.execute(
      `SELECT o.id,o.customer_name,o.phone,o.address,o.total,o.status,o.created_at,u.email,
       GROUP_CONCAT(CONCAT(oi.item_name,' × ',oi.quantity) SEPARATOR ', ') AS items
       FROM orders o JOIN users u ON u.id=o.user_id LEFT JOIN order_items oi ON oi.order_id=o.id
       GROUP BY o.id ORDER BY o.id DESC`);
    res.json(rows);
  } catch(e) { next(e); }
});
app.post('/api/admin/products', auth, adminOnly, async (req,res,next) => {
  try {
    const name=clean(req.body.name), description=clean(req.body.description), category=clean(req.body.category), price=Number(req.body.price), image_url=clean(req.body.image_url);
    if (!name || !description || !['Starters','Main Course','Desserts','Drinks'].includes(category) || !Number.isFinite(price) || price<=0)
      return res.status(400).json({error:'Enter valid product details and category.'});
    const [r]=await pool.execute('INSERT INTO products(name,description,price,category,image_url) VALUES(?,?,?,?,?)',[name,description,price,category,image_url]);
    res.status(201).json({id:r.insertId,message:'Food item added.'});
  } catch(e) { next(e); }
});
app.patch('/api/admin/products/:id', auth, adminOnly, async (req,res,next) => {
  try {
    const price=Number(req.body.price);
    if (!Number.isFinite(price) || price<=0) return res.status(400).json({error:'Enter a valid price.'});
    const [r]=await pool.execute('UPDATE products SET price=? WHERE id=?',[price,Number(req.params.id)]);
    if (!r.affectedRows) return res.status(404).json({error:'Food item not found.'});
    res.json({message:'Price updated.'});
  } catch(e) { next(e); }
});
app.delete('/api/admin/products/:id', auth, adminOnly, async (req,res,next) => {
  try {
    const [r]=await pool.execute('UPDATE products SET active=0 WHERE id=?',[Number(req.params.id)]);
    if (!r.affectedRows) return res.status(404).json({error:'Food item not found.'});
    res.json({message:'Food item deleted.'});
  } catch(e) { next(e); }
});
app.patch('/api/admin/orders/:id/status', auth, adminOnly, async (req,res,next) => {
  try {
    const status=clean(req.body.status);
    if (!['Pending','Preparing','Ready','Completed','Cancelled'].includes(status))
      return res.status(400).json({error:'Invalid order status.'});
    const [r]=await pool.execute('UPDATE orders SET status=? WHERE id=?',[status,Number(req.params.id)]);
    if (!r.affectedRows) return res.status(404).json({error:'Order not found.'});
    res.json({message:'Order status updated.'});
  } catch(e) { next(e); }
});
app.use((err,req,res,next) => {
  console.error(err);
  res.status(500).json({error:'Something went wrong. Check server and database settings.'});
});

async function init() {
  await pool.execute(`CREATE TABLE IF NOT EXISTS users(
    id INT AUTO_INCREMENT PRIMARY KEY,name VARCHAR(100) NOT NULL,email VARCHAR(190) NOT NULL UNIQUE,
    phone VARCHAR(30) NOT NULL,password_hash VARCHAR(255) NOT NULL,role ENUM('customer','admin') NOT NULL DEFAULT 'customer',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`);
  await pool.execute(`CREATE TABLE IF NOT EXISTS sessions(
    id BIGINT AUTO_INCREMENT PRIMARY KEY,token_hash CHAR(64) NOT NULL UNIQUE,user_id INT NOT NULL,
    expires_at DATETIME NOT NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE)`);
  await pool.execute(`CREATE TABLE IF NOT EXISTS products(
    id INT AUTO_INCREMENT PRIMARY KEY,name VARCHAR(120) NOT NULL,description TEXT NOT NULL,
    price DECIMAL(10,2) NOT NULL,category ENUM('Starters','Main Course','Desserts','Drinks') NOT NULL,
    image_url TEXT,active BOOLEAN NOT NULL DEFAULT TRUE,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`);
  await pool.execute(`CREATE TABLE IF NOT EXISTS orders(
    id INT AUTO_INCREMENT PRIMARY KEY,user_id INT NOT NULL,customer_name VARCHAR(100) NOT NULL,
    phone VARCHAR(30) NOT NULL,address TEXT NOT NULL,total DECIMAL(10,2) NOT NULL,
    status ENUM('Pending','Preparing','Ready','Completed','Cancelled') NOT NULL DEFAULT 'Pending',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,FOREIGN KEY(user_id) REFERENCES users(id))`);
  await pool.execute(`CREATE TABLE IF NOT EXISTS order_items(
    id INT AUTO_INCREMENT PRIMARY KEY,order_id INT NOT NULL,product_id INT NULL,item_name VARCHAR(120) NOT NULL,
    unit_price DECIMAL(10,2) NOT NULL,quantity INT NOT NULL,
    FOREIGN KEY(order_id) REFERENCES orders(id) ON DELETE CASCADE,
    FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE SET NULL)`);
  const [p]=await pool.execute('SELECT COUNT(*) AS n FROM products');
  if (!p[0].n) {
    const seed=[
      ['Paneer Tikka','Smoky grilled paneer with spices.',220,'Starters',''],
      ['Veg Spring Rolls','Crispy rolls filled with fresh vegetables.',160,'Starters',''],
      ['Chicken 65','Spicy, crispy chicken bites.',240,'Starters',''],
      ['Kerala Parotta','Flaky layered Kerala-style bread.',35,'Main Course',''],
      ['Malabar Chicken Biryani','Aromatic rice with traditional Malabar spices.',260,'Main Course',''],
      ['Paneer Butter Masala','Paneer in a creamy tomato gravy.',230,'Main Course',''],
      ['Veg Fried Rice','Wok-tossed rice with vegetables.',180,'Main Course',''],
      ['Gulab Jamun','Soft milk dumplings in sugar syrup.',90,'Desserts',''],
      ['Chocolate Brownie','Rich chocolate brownie.',120,'Desserts',''],
      ['Fresh Lime Soda','Refreshing lime soda.',70,'Drinks',''],
      ['Mango Lassi','Creamy yogurt drink with mango.',110,'Drinks','']
    ];
    for (const x of seed) await pool.execute('INSERT INTO products(name,description,price,category,image_url) VALUES(?,?,?,?,?)',x);
  }
  const adminEmail=(process.env.ADMIN_EMAIL||'admin@spicegarden.com').toLowerCase();
  const adminPassword=process.env.ADMIN_PASSWORD||'ChangeThisAdminPassword123';
  const [a]=await pool.execute('SELECT id FROM users WHERE email=?',[adminEmail]);
  if (!a.length) await pool.execute('INSERT INTO users(name,email,phone,password_hash,role) VALUES(?,?,?,?,?)',
    ['Restaurant Admin',adminEmail,'0000000000',await hashPassword(adminPassword),'admin']);
  app.listen(PORT,()=>console.log(`Spice Garden is running at http://localhost:${PORT}`));
}
init().catch(e=>{console.error('Startup failed. Check MySQL and .env settings.',e);process.exit(1);});
