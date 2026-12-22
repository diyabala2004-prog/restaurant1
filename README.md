# Spice Garden – Restaurant Ordering Application

## Requirements
- Node.js 22.9 or newer
- MySQL 8
- VS Code (recommended)

## Run locally
1. Open MySQL and create the database:
   `CREATE DATABASE restaurant CHARACTER SET utf8mb4;`
2. Copy `.env.example` to `.env`.
3. In `.env`, set your MySQL username/password and choose a strong `ADMIN_PASSWORD`.
4. Open a terminal in this project folder (the folder containing `package.json`).
5. Run `npm install`.
6. Run `npm start`.
7. Open `http://localhost:3000`.

The application creates its tables, sample menu and admin account on first start.
Admin login uses `ADMIN_EMAIL` and `ADMIN_PASSWORD` from `.env`.

## Features
- Home, menu, about and contact pages
- Menu categories, add to cart, quantity controls and checkout
- Customer registration and login
- Server-side order price calculation
- Admin menu management and order status updates
- Password hashing, HttpOnly session cookie and admin-only APIs

## Public deployment
Deploy the project to a Node hosting provider and attach a MySQL 8 database.
Set environment variables from `.env.example` in the hosting dashboard. Use `NODE_ENV=production`,
set the database connection values, and use a long unique admin password. Never upload `.env`
or `node_modules` to GitHub. Generate a public domain from the hosting provider.

## Notes
This is a learning project. It does not include online payments, password reset, email/phone
verification, or image upload. Food image URLs can be added through the database; sample items
use a fallback food image in the menu.
