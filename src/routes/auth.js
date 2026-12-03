const express = require('express');
const bcrypt = require('bcryptjs');
const { requireAuth, toSafeUser } = require('../middleware/auth');
const { logAudit } = require('../services/audit');

function createAuthRouter(db) {
  const router = express.Router();

  router.post('/login', (req, res, next) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');

      if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required' });
      }

      const row = db.prepare(`
        SELECT u.*, r.name AS role_name, r.display_name AS role_display_name
        FROM users u
        JOIN roles r ON r.id = u.role_id
        WHERE LOWER(u.email) = ?
      `).get(email);

      if (!row || !bcrypt.compareSync(password, row.password_hash)) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }

      if (row.status !== 'active') {
        return res.status(403).json({ error: 'Your account has been deactivated. Contact an administrator.' });
      }

      req.session.setUser(row.id);

      logAudit(db, {
        userId: row.id,
        action: 'USER_LOGIN',
        entityType: 'user',
        entityId: row.id,
        details: `${row.full_name} (${row.role_name}) signed in`
      });

      return res.json({ user: toSafeUser(row) });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/logout', (req, res, next) => {
    try {
      const userId = req.session?.userId || null;
      if (userId) {
        logAudit(db, {
          userId,
          action: 'USER_LOGOUT',
          entityType: 'user',
          entityId: userId,
          details: 'User signed out'
        });
      }
      req.session.destroy((err) => {
        if (err) return next(err);
        return res.json({ ok: true });
      });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/me', requireAuth(db), (req, res) => {
    return res.json({ user: req.user });
  });

  router.post('/register', (req, res, next) => {
    try {
      const fullName = String(req.body?.full_name || '').trim();
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      const roleName = String(req.body?.role_name || 'cashier').trim();

      if (!fullName) return res.status(400).json({ error: 'Full name is required' });
      if (!email || !email.includes('@')) return res.status(400).json({ error: 'Valid email address is required' });
      if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });

      const allowedSelfRoles = ['cashier', 'inventory_officer', 'manager', 'admin'];
      if (!allowedSelfRoles.includes(roleName)) {
        return res.status(400).json({ error: 'Invalid role selected for registration' });
      }

      const existing = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(email);
      if (existing) {
        return res.status(409).json({ error: 'An account with this email already exists' });
      }

      const role = db.prepare('SELECT id, name, display_name FROM roles WHERE name = ?').get(roleName);
      if (!role) return res.status(400).json({ error: 'Selected role not found' });

      const passwordHash = bcrypt.hashSync(password, 10);
      const info = db.prepare(`
        INSERT INTO users (full_name, email, password_hash, role_id, status)
        VALUES (?, ?, ?, ?, 'active')
      `).run(fullName, email, passwordHash, role.id);

      const newId = Number(info.lastInsertRowid);
      const created = db.prepare(`
        SELECT u.id, u.full_name, u.email, u.role_id, u.status, u.created_at,
               r.name AS role_name, r.display_name AS role_display_name
        FROM users u
        JOIN roles r ON r.id = u.role_id
        WHERE u.id = ?
      `).get(newId);

      req.session.setUser(newId);

      logAudit(db, {
        userId: newId,
        action: 'USER_REGISTERED',
        entityType: 'user',
        entityId: newId,
        details: `${fullName} (${email}) created an account as ${role.display_name}`
      });

      return res.status(201).json({
        message: 'Account created successfully!',
        user: toSafeUser(created)
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

module.exports = createAuthRouter;
