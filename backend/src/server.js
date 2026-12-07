import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import pg from 'pg';

const { Pool } = pg;
const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.POSTGRES_PRISMA_URL || process.env.DATABASE_URL_UNPOOLED || '';
const pool = new Pool({
  connectionString: databaseUrl.replace(/([?&])sslmode=require(?=&|$)/, '$1sslmode=verify-full'),
  // A single connection per serverless instance caused requests to queue behind
  // long-running work (and deadlock when code asked the pool for a second
  // connection mid-transaction). Allow a few connections so concurrent API
  // calls can proceed, but keep the count low enough for hosted Postgres limits.
  max: process.env.VERCEL ? 4 : 10,
  // Neon can take several seconds to establish a TLS connection after it has
  // been idle. Keep idle connections around longer and detect dead sockets
  // early so the first request after a pause reuses a healthy connection.
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 20000,
  keepAlive: true,
  keepAliveInitialDelayMillis: 10000,
});

// Idle database connections can be dropped by the hosted Postgres provider.
// Without this listener that event is unhandled and crashes the process.
pool.on('error', (error) => {
  console.error('Unexpected database pool error:', error.message);
});

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

// Express 4 does not forward rejected promises to the error middleware, so an
// async database error would crash the process. Wrap async route handlers.
const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
  const register = app[method].bind(app);
  app[method] = (route, ...handlers) => register(route, ...handlers.map((handler) =>
    typeof handler === 'function' && handler.length < 4 ? asyncRoute(handler) : handler));
}

const roles = ['Admin', 'Storekeeper', 'Site Engineer', 'Procurement', 'Manager'];
const roleGroups = {
  inventory: ['Admin', 'Storekeeper'],
  materials: ['Admin', 'Storekeeper', 'Procurement'],
  projects: ['Admin', 'Manager', 'Site Engineer'],
  suppliers: ['Admin', 'Procurement'],
  procurement: ['Admin', 'Procurement'],
  requests: ['Admin', 'Site Engineer'],
  approvals: ['Admin', 'Manager'],
  equipment: ['Admin', 'Storekeeper'],
  equipmentAssign: ['Admin', 'Storekeeper', 'Site Engineer'],
};

async function query(text, params = []) {
  const result = await pool.query(text, params);
  return result.rows;
}
async function scalar(text, params = []) {
  const result = await pool.query(text, params);
  return result.rows[0] || null;
}

async function initializeDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY, username TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
      role TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL
    );
    CREATE TABLE IF NOT EXISTS audit_logs (
      id SERIAL PRIMARY KEY, user_id INTEGER, username TEXT NOT NULL, role TEXT NOT NULL,
      action TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id INTEGER, details TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS warehouses (
      id SERIAL PRIMARY KEY, name TEXT NOT NULL, location TEXT DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS projects (
      id SERIAL PRIMARY KEY, name TEXT NOT NULL, location TEXT DEFAULT '', status TEXT DEFAULT 'Active'
    );
    CREATE TABLE IF NOT EXISTS suppliers (
      id SERIAL PRIMARY KEY, name TEXT NOT NULL, phone TEXT DEFAULT '', email TEXT DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS materials (
      id SERIAL PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, category TEXT NOT NULL,
      unit TEXT NOT NULL, min_stock DOUBLE PRECISION NOT NULL DEFAULT 0,
      unit_cost DOUBLE PRECISION NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS material_categories (
      id SERIAL PRIMARY KEY, name TEXT NOT NULL UNIQUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS stock_transfers (
      id SERIAL PRIMARY KEY, reference TEXT NOT NULL UNIQUE,
      source_warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
      destination_warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
      status TEXT NOT NULL DEFAULT 'COMPLETED', created_by INTEGER, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS purchase_orders (
      id SERIAL PRIMARY KEY, number TEXT NOT NULL UNIQUE, supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
      status TEXT NOT NULL DEFAULT 'OPEN', expected_at TEXT, notes TEXT DEFAULT '', created_by INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS po_box TEXT NOT NULL DEFAULT '';
    CREATE TABLE IF NOT EXISTS purchase_order_items (
      id SERIAL PRIMARY KEY, purchase_order_id INTEGER NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
      material_id INTEGER NOT NULL REFERENCES materials(id), quantity DOUBLE PRECISION NOT NULL,
      received_quantity DOUBLE PRECISION NOT NULL DEFAULT 0, unit_cost DOUBLE PRECISION NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS goods_received_notes (
      id SERIAL PRIMARY KEY, number TEXT NOT NULL UNIQUE, purchase_order_id INTEGER NOT NULL,
      warehouse_id INTEGER NOT NULL REFERENCES warehouses(id), received_by INTEGER,
      reference TEXT DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS material_requests (
      id SERIAL PRIMARY KEY, number TEXT NOT NULL UNIQUE, project_id INTEGER NOT NULL REFERENCES projects(id),
      requested_by INTEGER NOT NULL REFERENCES users(id), status TEXT NOT NULL DEFAULT 'PENDING',
      notes TEXT DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS material_request_items (
      id SERIAL PRIMARY KEY, request_id INTEGER NOT NULL REFERENCES material_requests(id) ON DELETE CASCADE,
      material_id INTEGER NOT NULL REFERENCES materials(id), quantity DOUBLE PRECISION NOT NULL
    );
    CREATE TABLE IF NOT EXISTS transactions (
      id SERIAL PRIMARY KEY, material_id INTEGER NOT NULL REFERENCES materials(id), type TEXT NOT NULL,
      quantity DOUBLE PRECISION NOT NULL, unit_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
      warehouse_id INTEGER REFERENCES warehouses(id), project_id INTEGER REFERENCES projects(id),
      reference TEXT DEFAULT '', notes TEXT DEFAULT '', purchase_order_id INTEGER,
      grn_id INTEGER, transfer_id INTEGER, request_id INTEGER, created_by INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS equipment (
      id SERIAL PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Equipment', serial_number TEXT NOT NULL DEFAULT '',
      warehouse_id INTEGER REFERENCES warehouses(id), status TEXT NOT NULL DEFAULT 'AVAILABLE',
      purchase_date TEXT NOT NULL DEFAULT '', purchase_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS equipment_assignments (
      id SERIAL PRIMARY KEY, equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
      project_id INTEGER REFERENCES projects(id), assigned_to TEXT NOT NULL, assigned_by INTEGER,
      assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), expected_return TEXT NOT NULL DEFAULT '',
      returned_at TIMESTAMPTZ, condition_out TEXT NOT NULL DEFAULT '',
      condition_in TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS equipment_maintenance (
      id SERIAL PRIMARY KEY, equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
      type TEXT NOT NULL DEFAULT 'SERVICE', description TEXT NOT NULL DEFAULT '',
      vendor TEXT NOT NULL DEFAULT '', cost DOUBLE PRECISION NOT NULL DEFAULT 0,
      started_at TEXT NOT NULL DEFAULT '', completed_at TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'OPEN', created_by INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS equipment_assignments_open_idx
      ON equipment_assignments(equipment_id) WHERE returned_at IS NULL;
    CREATE INDEX IF NOT EXISTS equipment_maintenance_open_idx
      ON equipment_maintenance(equipment_id) WHERE status='OPEN';
  `);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [882711]);
    const warehouseCount = Number((await client.query('SELECT COUNT(*) count FROM warehouses')).rows[0].count);
    if (!warehouseCount) {
      await client.query(`INSERT INTO warehouses(name,location) VALUES
        ('Main Warehouse','Addis Ababa'),('Site Warehouse','Project Site')`);
    }
    const projectCount = Number((await client.query('SELECT COUNT(*) count FROM projects')).rows[0].count);
    if (!projectCount) {
      await client.query(`INSERT INTO projects(name,location) VALUES ('Building A','Bole'),('Road Project','Akaki')`);
    }
    const materialCount = Number((await client.query('SELECT COUNT(*) count FROM materials')).rows[0].count);
    if (!materialCount) {
      await client.query(`INSERT INTO materials(code,name,category,unit,min_stock,unit_cost) VALUES
        ('CEM-001','Portland Cement','Cement','Bag',100,450),
        ('STE-001','Rebar 12mm','Steel','Ton',2,42000),
        ('SND-001','Sand','Aggregate','m³',20,1800)`);
      await client.query(`INSERT INTO transactions(material_id,type,quantity,unit_cost,warehouse_id,reference)
        SELECT id,'IN', CASE code WHEN 'CEM-001' THEN 300 WHEN 'STE-001' THEN 5 ELSE 50 END,
        unit_cost,1,CASE code WHEN 'CEM-001' THEN 'GRN-001' WHEN 'STE-001' THEN 'GRN-002' ELSE 'GRN-003' END
        FROM materials WHERE code IN ('CEM-001','STE-001','SND-001')`);
    }
    const categoryCount = Number((await client.query('SELECT COUNT(*) count FROM material_categories')).rows[0].count);
    if (!categoryCount) {
      await client.query(`INSERT INTO material_categories(name) VALUES
        ('Cement'),('Steel/Rebar'),('Sand'),('Aggregate'),('Blocks'),('Bricks'),('Electrical/Plumbing'),('Other')`);
    }
    const equipmentCount = Number((await client.query('SELECT COUNT(*) count FROM equipment')).rows[0].count);
    if (!equipmentCount) {
      await client.query(`INSERT INTO equipment(code,name,category,serial_number,warehouse_id,status,purchase_date,purchase_cost,notes) VALUES
        ('EQ-001','Concrete Mixer 400L','Heavy Equipment','CMX-400-2291',1,'AVAILABLE','2023-04-12',185000,'Diesel site mixer'),
        ('EQ-002','Plate Compactor','Heavy Equipment','PC-77120',1,'AVAILABLE','2023-07-08',96000,''),
        ('PT-001','Rotary Hammer Drill','Power Tools','RH-88231',1,'ASSIGNED','2024-01-20',28500,''),
        ('SV-001','Total Station','Survey Equipment','TS-2024-441',2,'MAINTENANCE','2022-09-05',410000,'Annual calibration'),
        ('HT-001','Tool Kit — Site Crew','Hand Tools','TK-5510',2,'AVAILABLE','2024-03-11',14500,'Complete hand tool set')`);
      await client.query(`INSERT INTO equipment_assignments(equipment_id,project_id,assigned_to,expected_return,condition_out,notes)
        SELECT e.id,(SELECT id FROM projects WHERE name='Building A' LIMIT 1),'Dawit Bekele',
          to_char(CURRENT_DATE + 7,'YYYY-MM-DD'),'Good','Drilling works on Building A'
        FROM equipment e WHERE e.code='PT-001'`);
      await client.query(`INSERT INTO equipment_maintenance(equipment_id,type,description,vendor,started_at,status)
        SELECT e.id,'SERVICE','Annual calibration','Geo Instruments Ltd',to_char(CURRENT_DATE - 2,'YYYY-MM-DD'),'OPEN'
        FROM equipment e WHERE e.code='SV-001'`);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

let databaseReady;
function ensureDatabase() {
  if (!databaseReady) {
    databaseReady = initializeDatabase().catch(error => {
      databaseReady = undefined;
      throw error;
    });
  }
  return databaseReady;
}

app.get('/api/health', (_req, res) => res.json({
  ok: true,
  database: databaseUrl ? 'configured' : 'missing DATABASE_URL',
}));

app.use(async (_req, _res, next) => {
  if (!databaseUrl) {
    const error = new Error('DATABASE_URL is not configured. Set DATABASE_URL (or a Vercel Postgres connection string) in the Vercel project environment variables, then redeploy.');
    error.status = 503;
    return next(error);
  }
  try {
    await ensureDatabase();
    next();
  } catch (error) {
    next(error);
  }
});

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return `${salt}:${crypto.scryptSync(password, salt, 64).toString('hex')}`;
}
function verifyPassword(password, storedHash) {
  const [salt, expectedHex] = storedHash?.split(':') || [];
  if (!salt || !expectedHex) return false;
  const actual = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}
async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  await pool.query('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES ($1,$2,$3)',
    [tokenHash, userId, new Date(Date.now() + 12 * 60 * 60 * 1000)]);
  return token;
}
async function audit(user, action, entityType, entityId, details = '') {
  await pool.query(`INSERT INTO audit_logs(user_id,username,role,action,entity_type,entity_id,details)
    VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [user?.id ?? null, user?.username ?? 'system', user?.role ?? 'system', action, entityType,
      entityId ?? null, String(details).slice(0, 2000)]);
}
function isLoopback(address = '') {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}
function positive(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}
function isoDate(value) {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  if (!text) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(`${text}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text ? null : text;
}
async function requireAuth(req, res, next) {
  try {
    const token = req.get('authorization')?.replace(/^Bearer\s+/i, '');
    if (!token) return res.status(401).json({ error: 'Authentication required' });
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const session = await scalar(`SELECT u.id,u.username,u.role,u.active,s.token_hash
      FROM sessions s JOIN users u ON u.id=s.user_id
      WHERE s.token_hash=$1 AND s.expires_at>NOW()`, [tokenHash]);
    if (!session || !session.active) return res.status(401).json({ error: 'Session expired or inactive' });
    req.user = session;
    req.sessionHash = tokenHash;
    next();
  } catch (error) {
    next(error);
  }
}
function allow(...allowedRoles) {
  return (req, res, next) => {
    if (!allowedRoles.includes(req.user.role)) return res.status(403).json({ error: 'You do not have permission to perform this action' });
    next();
  };
}
async function getStock(materialId, warehouseId = null) {
  const row = await scalar(`SELECT COALESCE(SUM(CASE
    WHEN type IN ('IN','RETURN','TRANSFER_IN') THEN quantity
    WHEN type IN ('OUT','TRANSFER_OUT') THEN -quantity
    WHEN type='ADJUSTMENT' THEN quantity ELSE 0 END),0) stock
    FROM transactions WHERE material_id=$1${warehouseId ? ' AND warehouse_id=$2' : ''}`,
    warehouseId ? [materialId, warehouseId] : [materialId]);
  return Number(row.stock);
}
async function activeMaterialExists(id) {
  return !!await scalar('SELECT id FROM materials WHERE id=$1 AND active=1', [id]);
}
async function activeEquipmentExists(id) {
  return !!await scalar('SELECT id FROM equipment WHERE id=$1 AND active=1', [id]);
}
async function transactionExists(id, table, column) {
  if (!['warehouses','projects','suppliers','purchase_orders'].includes(table)) return false;
  if (!['id'].includes(column)) return false;
  return !!await scalar(`SELECT id FROM ${table} WHERE ${column}=$1`, [id]);
}

app.get('/api/auth/status', async (req, res) => {
  res.json({ setupRequired: Number((await scalar('SELECT COUNT(*) count FROM users')).count) === 0 });
});
app.post('/api/auth/setup', async (req, res) => {
  if (process.env.VERCEL) {
    const setupKey = process.env.INITIAL_ADMIN_SETUP_KEY;
    const submittedKey = req.get('x-initial-admin-setup-key') || '';
    if (!setupKey) return res.status(503).json({ error: 'Initial administrator setup is not configured' });
    const expected = Buffer.from(setupKey);
    const actual = Buffer.from(submittedKey);
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
      return res.status(403).json({ error: 'A valid initial setup key is required' });
    }
  } else if (!isLoopback(req.socket.remoteAddress)) {
    return res.status(403).json({ error: 'Initial setup is available only from this computer' });
  }
  const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  if (!/^[a-zA-Z0-9._-]{3,40}$/.test(username)) return res.status(400).json({ error: 'Username must be 3–40 characters using letters, numbers, dots, underscores or hyphens' });
  if (password.length < 3) return res.status(400).json({ error: 'Password must be at least 3 characters' });
  try {
    const client = await pool.connect();
    let user;
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [882712]);
      const count = Number((await client.query('SELECT COUNT(*) count FROM users')).rows[0].count);
      if (count !== 0) throw new Error('Setup is already complete');
      const result = await client.query('INSERT INTO users(username,password_hash,role) VALUES ($1,$2,$3) RETURNING id,username,role',
        [username, hashPassword(password), 'Admin']);
      user = result.rows[0];
      await client.query(`INSERT INTO audit_logs(user_id,username,role,action,entity_type,entity_id,details)
        VALUES ($1,$2,$3,'CREATE','user',$1,'Initial administrator setup')`,
        [user.id, user.username, user.role]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    res.status(201).json({ token: await createSession(user.id), user });
  } catch (error) {
    res.status(409).json({ error: error.message });
  }
});
app.post('/api/auth/login', async (req, res) => {
  const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const record = await scalar('SELECT * FROM users WHERE LOWER(username)=LOWER($1) AND active=1', [username]);
  if (!record || !verifyPassword(password, record.password_hash)) return res.status(401).json({ error: 'Invalid username or password' });
  const user = { id: record.id, username: record.username, role: record.role };
  await audit(user, 'LOGIN', 'session', null);
  res.json({ token: await createSession(user.id), user });
});
app.use('/api', requireAuth);
app.get('/api/auth/me', (req, res) => res.json({ user: { id: req.user.id, username: req.user.username, role: req.user.role } }));
app.post('/api/auth/logout', async (req, res) => {
  await audit(req.user, 'LOGOUT', 'session', null);
  await pool.query('DELETE FROM sessions WHERE token_hash=$1', [req.sessionHash]);
  res.status(204).end();
});

const stockSQL = `
  SELECT m.id,m.code,m.name,m.category,m.unit,m.min_stock,m.unit_cost,
    COALESCE(SUM(CASE WHEN t.type IN ('IN','RETURN','TRANSFER_IN') THEN t.quantity
      WHEN t.type IN ('OUT','TRANSFER_OUT') THEN -t.quantity
      WHEN t.type='ADJUSTMENT' THEN t.quantity ELSE 0 END),0) stock,
    COALESCE(SUM(CASE WHEN t.type IN ('IN','RETURN','TRANSFER_IN') THEN t.quantity
      WHEN t.type='ADJUSTMENT' AND t.quantity>0 THEN t.quantity ELSE 0 END),0) total_in,
    COALESCE(SUM(CASE WHEN t.type IN ('OUT','TRANSFER_OUT') THEN ABS(t.quantity)
      WHEN t.type='ADJUSTMENT' AND t.quantity<0 THEN -t.quantity ELSE 0 END),0) total_out
  FROM materials m LEFT JOIN transactions t ON t.material_id=m.id
  WHERE m.active=1 GROUP BY m.id ORDER BY m.name`;

app.get('/api/dashboard', async (req, res) => {
  const rows = await query(stockSQL);
  const count = await scalar('SELECT COUNT(*) count FROM transactions');
  const stockValue = rows.reduce((sum, row) => sum + Number(row.stock) * Number(row.unit_cost), 0);
  const lowStock = rows.filter((row) => Number(row.stock) <= Number(row.min_stock)).length;
  const equipmentRows = await query("SELECT status,purchase_cost FROM equipment WHERE active=1");
  const equipmentOverdueRow = await scalar(`SELECT COUNT(*) count FROM equipment_assignments a
    JOIN equipment e ON e.id=a.equipment_id
    WHERE e.active=1 AND a.returned_at IS NULL AND a.expected_return<>''
      AND a.expected_return < to_char(CURRENT_DATE,'YYYY-MM-DD')`);
  const equipmentCount = (status) => equipmentRows.filter((row) => row.status === status).length;
  res.json({
    totalMaterials: rows.length,
    totalTransactions: Number(count.count),
    stockValue,
    lowStock,
    materials: rows,
    equipmentTotal: equipmentRows.length,
    equipmentAvailable: equipmentCount('AVAILABLE'),
    equipmentAssigned: equipmentCount('ASSIGNED'),
    equipmentMaintenance: equipmentCount('MAINTENANCE'),
    equipmentRetired: equipmentCount('RETIRED'),
    equipmentOverdue: Number(equipmentOverdueRow.count),
    equipmentValue: equipmentRows.reduce((sum, row) => sum + Number(row.purchase_cost), 0),
  });
});
app.get('/api/materials', async (req, res) => res.json(await query(stockSQL)));
app.post('/api/materials', allow(...roleGroups.materials), async (req, res) => {
  const { code, name, category, unit } = req.body;
  if (![code, name, category, unit].every((field) => typeof field === 'string' && field.trim())) return res.status(400).json({ error: 'Code, name, category, and unit are required' });
  const minStock = Number(req.body.min_stock ?? 0), unitCost = Number(req.body.unit_cost ?? 0);
  if (!Number.isFinite(minStock) || minStock < 0 || !Number.isFinite(unitCost) || unitCost < 0) return res.status(400).json({ error: 'Minimum stock and unit cost must be non-negative numbers' });
  try {
    const result = await scalar('INSERT INTO materials(code,name,category,unit,min_stock,unit_cost) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
      [code.trim(), name.trim(), category.trim(), unit.trim(), minStock, unitCost]);
    await audit(req.user, 'CREATE', 'material', result.id, code.trim());
    res.status(201).json({ id: result.id });
  } catch (error) { res.status(409).json({ error: error.message }); }
});
app.patch('/api/materials/:id', allow(...roleGroups.materials), async (req, res) => {
  const id = Number(req.params.id), { code, name, category, unit } = req.body;
  if (![code, name, category, unit].every((field) => typeof field === 'string' && field.trim())) return res.status(400).json({ error: 'Code, name, category, and unit are required' });
  const minStock = Number(req.body.min_stock), unitCost = Number(req.body.unit_cost);
  if (!Number.isFinite(minStock) || minStock < 0 || !Number.isFinite(unitCost) || unitCost < 0) return res.status(400).json({ error: 'Minimum stock and unit cost must be non-negative numbers' });
  if (!await activeMaterialExists(id)) return res.status(404).json({ error: 'Material not found' });
  await pool.query('UPDATE materials SET code=$1,name=$2,category=$3,unit=$4,min_stock=$5,unit_cost=$6 WHERE id=$7',
    [code.trim(), name.trim(), category.trim(), unit.trim(), minStock, unitCost, id]);
  await audit(req.user, 'UPDATE', 'material', id, code.trim());
  res.json({ ok: true });
});
app.delete('/api/materials/:id', allow(...roleGroups.materials), async (req, res) => {
  const id = Number(req.params.id);
  if (!await activeMaterialExists(id)) return res.status(404).json({ error: 'Material not found' });
  if (Math.abs(await getStock(id)) > 1e-9) return res.status(409).json({ error: 'Material has stock remaining. Adjust its stock to zero before deleting it.' });
  const pendingOrder = await scalar(`SELECT 1 FROM purchase_order_items poi JOIN purchase_orders po ON po.id=poi.purchase_order_id
    WHERE poi.material_id=$1 AND poi.received_quantity<poi.quantity AND po.status!='CLOSED' LIMIT 1`, [id]);
  const pendingRequest = await scalar(`SELECT 1 FROM material_request_items mri JOIN material_requests mr ON mr.id=mri.request_id
    WHERE mri.material_id=$1 AND mr.status IN ('PENDING','APPROVED') LIMIT 1`, [id]);
  if (pendingOrder || pendingRequest) return res.status(409).json({ error: 'Material is part of an open purchase order or request and cannot be deleted yet.' });
  await pool.query('UPDATE materials SET active=0 WHERE id=$1', [id]);
  await audit(req.user, 'ARCHIVE', 'material', id);
  res.json({ ok: true });
});

app.get('/api/categories', async (req, res) => res.json(await query('SELECT * FROM material_categories ORDER BY name')));
app.post('/api/categories', allow(...roleGroups.materials), async (req, res) => {
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  if (!name) return res.status(400).json({ error: 'Category name is required' });
  if (name.length > 60) return res.status(400).json({ error: 'Category name must be 60 characters or fewer' });
  try {
    const result = await scalar('INSERT INTO material_categories(name) VALUES ($1) RETURNING id,name', [name]);
    await audit(req.user, 'CREATE', 'category', result.id, name);
    res.status(201).json(result);
  } catch (error) {
    res.status(409).json({ error: error.code === '23505' ? 'Category already exists' : error.message });
  }
});
app.delete('/api/categories/:id', allow(...roleGroups.materials), async (req, res) => {
  const id = Number(req.params.id);
  const category = await scalar('SELECT * FROM material_categories WHERE id=$1', [id]);
  if (!category) return res.status(404).json({ error: 'Category not found' });
  const inUse = await scalar('SELECT 1 FROM materials WHERE active=1 AND LOWER(category)=LOWER($1) LIMIT 1', [category.name]);
  if (inUse) return res.status(409).json({ error: 'This category is used by an active material and cannot be removed' });
  await pool.query('DELETE FROM material_categories WHERE id=$1', [id]);
  await audit(req.user, 'DELETE', 'category', id, category.name);
  res.json({ ok: true });
});

for (const [name, table, allowed] of [
  ['warehouses', 'warehouses', roleGroups.inventory],
  ['projects', 'projects', roleGroups.projects],
  ['suppliers', 'suppliers', roleGroups.suppliers],
]) {
  app.get(`/api/${name}`, async (req, res) => res.json(await query(`SELECT * FROM ${table} ORDER BY name`)));
  app.post(`/api/${name}`, allow(...allowed), async (req, res) => {
    const nameField = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    if (!nameField) return res.status(400).json({ error: `${name === 'projects' ? 'Project or site' : name[0].toUpperCase() + name.slice(1,-1)} name is required` });
    let text, params;
    if (table === 'warehouses') {
      text = 'INSERT INTO warehouses(name,location) VALUES ($1,$2) RETURNING id';
      params = [nameField, typeof req.body.location === 'string' ? req.body.location.trim() : ''];
    } else if (table === 'projects') {
      text = 'INSERT INTO projects(name,location,status) VALUES ($1,$2,$3) RETURNING id';
      params = [nameField, typeof req.body.location === 'string' ? req.body.location.trim() : '', typeof req.body.status === 'string' && req.body.status.trim() ? req.body.status.trim() : 'Active'];
    } else {
      text = 'INSERT INTO suppliers(name,phone,email) VALUES ($1,$2,$3) RETURNING id';
      params = [nameField, String(req.body.phone || '').trim(), String(req.body.email || '').trim()];
    }
    const result = await scalar(text, params);
    await audit(req.user, 'CREATE', table.slice(0,-1), result.id, nameField);
    res.status(201).json({ id: result.id });
  });

  app.put(`/api/${name}/:id`, allow('Admin'), async (req, res) => {
    const id = Number(req.params.id);
    const existing = await scalar(`SELECT * FROM ${table} WHERE id=$1`, [id]);
    if (!existing) return res.status(404).json({ error: `${name === 'projects' ? 'Project / site' : name[0].toUpperCase() + name.slice(1, -1)} not found` });
    const nameField = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    if (!nameField) return res.status(400).json({ error: `${name === 'projects' ? 'Project or site' : name[0].toUpperCase() + name.slice(1, -1)} name is required` });
    if (table === 'warehouses') {
      await pool.query('UPDATE warehouses SET name=$1, location=$2 WHERE id=$3', [nameField, typeof req.body.location === 'string' ? req.body.location.trim() : '', id]);
    } else if (table === 'projects') {
      await pool.query('UPDATE projects SET name=$1, location=$2, status=$3 WHERE id=$4', [
        nameField,
        typeof req.body.location === 'string' ? req.body.location.trim() : '',
        typeof req.body.status === 'string' && req.body.status.trim() ? req.body.status.trim() : (existing.status || 'Active'),
        id,
      ]);
    } else {
      await pool.query('UPDATE suppliers SET name=$1, phone=$2, email=$3 WHERE id=$4', [nameField, String(req.body.phone || '').trim(), String(req.body.email || '').trim(), id]);
    }
    await audit(req.user, 'UPDATE', table.slice(0, -1), id, nameField);
    res.json({ ok: true });
  });

  app.delete(`/api/${name}/:id`, allow('Admin'), async (req, res) => {
    const id = Number(req.params.id);
    const existing = await scalar(`SELECT * FROM ${table} WHERE id=$1`, [id]);
    if (!existing) return res.status(404).json({ error: `${name === 'projects' ? 'Project / site' : name[0].toUpperCase() + name.slice(1, -1)} not found` });
    if (table === 'warehouses') {
      const refs = await scalar(`SELECT
        (SELECT COUNT(*) FROM transactions WHERE warehouse_id=$1)
        + (SELECT COUNT(*) FROM stock_transfers WHERE source_warehouse_id=$1 OR destination_warehouse_id=$1)
        + (SELECT COUNT(*) FROM goods_receipts WHERE warehouse_id=$1)
        + (SELECT COUNT(*) FROM equipment WHERE warehouse_id=$1) AS count`, [id]);
      if (Number(refs?.count || 0) > 0) return res.status(409).json({ error: 'Warehouse cannot be deleted because it is linked to stock, transfers, receipts, or equipment records' });
    } else if (table === 'projects') {
      const refs = await scalar(`SELECT
        (SELECT COUNT(*) FROM transactions WHERE project_id=$1)
        + (SELECT COUNT(*) FROM material_requests WHERE project_id=$1)
        + (SELECT COUNT(*) FROM equipment_assignments WHERE project_id=$1) AS count`, [id]);
      if (Number(refs?.count || 0) > 0) return res.status(409).json({ error: 'Project / site cannot be deleted because it is linked to transactions, requests, or equipment assignments' });
    } else {
      const refs = await scalar(`SELECT COUNT(*) count FROM purchase_orders WHERE supplier_id=$1`, [id]);
      if (Number(refs?.count || 0) > 0) return res.status(409).json({ error: 'Supplier cannot be deleted because it is linked to purchase orders' });
    }
    await pool.query(`DELETE FROM ${table} WHERE id=$1`, [id]);
    await audit(req.user, 'DELETE', table.slice(0, -1), id, existing.name || String(id));
    res.json({ ok: true });
  });
}

app.get('/api/transactions', async (req, res) => res.json(await query(`SELECT t.*,m.code,m.name,w.name warehouse_name,p.name project_name,u.username created_by_name
  FROM transactions t JOIN materials m ON m.id=t.material_id LEFT JOIN warehouses w ON w.id=t.warehouse_id
  LEFT JOIN projects p ON p.id=t.project_id LEFT JOIN users u ON u.id=t.created_by ORDER BY t.id DESC`)));
app.post('/api/transactions', allow(...roleGroups.inventory), async (req, res) => {
  const { material_id, type, quantity, unit_cost, warehouse_id, project_id, reference, notes } = req.body;
  const qty = positive(quantity), cost = Number(unit_cost ?? 0);
  if (!material_id || !['IN','OUT'].includes(type) || !qty || !Number.isFinite(cost) || cost < 0) return res.status(400).json({ error: 'Enter a valid material, transaction type, quantity, and non-negative unit cost' });
  if (!await activeMaterialExists(material_id)) return res.status(400).json({ error: 'Material not found or inactive' });
  if (warehouse_id && !await transactionExists(warehouse_id,'warehouses','id')) return res.status(400).json({ error: 'Warehouse not found' });
  if (project_id && !await transactionExists(project_id,'projects','id')) return res.status(400).json({ error: 'Project not found' });
  if (type === 'OUT' && await getStock(material_id, warehouse_id || null) < qty) return res.status(400).json({ error: 'Insufficient stock at the selected warehouse' });
  const result = await scalar(`INSERT INTO transactions(material_id,type,quantity,unit_cost,warehouse_id,project_id,reference,notes,created_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [material_id,type,qty,cost,warehouse_id||null,project_id||null,String(reference||'').trim(),String(notes||'').trim(),req.user.id]);
  await audit(req.user,type,'transaction',result.id,`${type} ${qty} of material ${material_id}`);
  res.status(201).json({ id: result.id });
});
app.post('/api/adjustments', allow(...roleGroups.inventory), async (req, res) => {
  const quantity = positive(req.body.quantity), { material_id, warehouse_id, direction, reason, reference } = req.body;
  if (!material_id || !quantity || !['IN','OUT'].includes(direction) || typeof reason !== 'string' || !reason.trim()) return res.status(400).json({ error: 'Material, warehouse, positive quantity, direction, and reason are required' });
  if (!await activeMaterialExists(material_id) || (warehouse_id && !await transactionExists(warehouse_id,'warehouses','id'))) return res.status(400).json({ error: 'Material or warehouse not found' });
  if (direction === 'OUT' && await getStock(material_id,warehouse_id||null) < quantity) return res.status(400).json({ error: 'Adjustment would reduce stock below zero' });
  const result = await scalar(`INSERT INTO transactions(material_id,type,quantity,warehouse_id,reference,notes,created_by)
    VALUES ($1,'ADJUSTMENT',$2,$3,$4,$5,$6) RETURNING id`,
    [material_id,direction==='IN'?quantity:-quantity,warehouse_id||null,reference||'',reason.trim(),req.user.id]);
  await audit(req.user,'ADJUST','transaction',result.id,reason.trim());
  res.status(201).json({ id: result.id });
});
app.post('/api/returns', allow(...roleGroups.inventory), async (req, res) => {
  const quantity = positive(req.body.quantity), { material_id, warehouse_id, project_id, reason, reference } = req.body;
  if (!material_id || !quantity || typeof reason !== 'string' || !reason.trim()) return res.status(400).json({ error: 'Material, positive quantity, and return reason are required' });
  if (!await activeMaterialExists(material_id) || (warehouse_id && !await transactionExists(warehouse_id,'warehouses','id')) || (project_id && !await transactionExists(project_id,'projects','id'))) return res.status(400).json({ error: 'Material, warehouse, or project not found' });
  const result = await scalar(`INSERT INTO transactions(material_id,type,quantity,warehouse_id,project_id,reference,notes,created_by)
    VALUES ($1,'RETURN',$2,$3,$4,$5,$6,$7) RETURNING id`,
    [material_id,quantity,warehouse_id||null,project_id||null,reference||'',reason.trim(),req.user.id]);
  await audit(req.user,'RETURN','transaction',result.id,reason.trim());
  res.status(201).json({ id: result.id });
});

const equipmentSQL = `
  SELECT e.*,w.name warehouse_name,
    a.id assignment_id,a.assigned_to,a.assigned_at,a.expected_return,
    p.id current_project_id,p.name project_name,
    COALESCE(m.open_maintenance,0) open_maintenance,
    CASE WHEN a.id IS NOT NULL AND a.expected_return<>''
      AND a.expected_return < to_char(CURRENT_DATE,'YYYY-MM-DD') THEN 1 ELSE 0 END overdue
  FROM equipment e
  LEFT JOIN warehouses w ON w.id=e.warehouse_id
  LEFT JOIN LATERAL (SELECT ea.* FROM equipment_assignments ea
    WHERE ea.equipment_id=e.id AND ea.returned_at IS NULL ORDER BY ea.id DESC LIMIT 1) a ON TRUE
  LEFT JOIN projects p ON p.id=a.project_id
  LEFT JOIN LATERAL (SELECT COUNT(*)::int open_maintenance FROM equipment_maintenance em
    WHERE em.equipment_id=e.id AND em.status='OPEN') m ON TRUE
  WHERE e.active=1 ORDER BY e.name`;

app.get('/api/equipment', async (req, res) => res.json(await query(equipmentSQL)));
app.get('/api/equipment/assignments', async (req, res) => res.json(await query(`
  SELECT a.*,e.code,e.name,p.name project_name,u.username assigned_by_name,
    CASE WHEN a.returned_at IS NULL AND a.expected_return<>''
      AND a.expected_return < to_char(CURRENT_DATE,'YYYY-MM-DD') THEN 1 ELSE 0 END overdue
  FROM equipment_assignments a JOIN equipment e ON e.id=a.equipment_id
  LEFT JOIN projects p ON p.id=a.project_id LEFT JOIN users u ON u.id=a.assigned_by
  ORDER BY a.id DESC`)));
app.get('/api/equipment/maintenance', async (req, res) => res.json(await query(`
  SELECT m.*,e.code,e.name,u.username created_by_name
  FROM equipment_maintenance m JOIN equipment e ON e.id=m.equipment_id
  LEFT JOIN users u ON u.id=m.created_by ORDER BY m.id DESC`)));
app.get('/api/equipment/summary', async (req, res) => {
  const rows = await query(equipmentSQL);
  const summary = { total: rows.length, value: rows.reduce((sum, row) => sum + Number(row.purchase_cost), 0), overdue: rows.filter((row) => Number(row.overdue)).length };
  for (const status of ['AVAILABLE', 'ASSIGNED', 'MAINTENANCE', 'RETIRED']) {
    summary[status.toLowerCase()] = rows.filter((row) => row.status === status).length;
  }
  summary.byWarehouse = await query(`SELECT COALESCE(w.name,'Unassigned') warehouse,COUNT(*) total,
    SUM(CASE WHEN e.status='AVAILABLE' THEN 1 ELSE 0 END) available,
    SUM(CASE WHEN e.status='ASSIGNED' THEN 1 ELSE 0 END) assigned,
    SUM(CASE WHEN e.status='MAINTENANCE' THEN 1 ELSE 0 END) maintenance,
    COALESCE(SUM(e.purchase_cost),0) value
    FROM equipment e LEFT JOIN warehouses w ON w.id=e.warehouse_id
    WHERE e.active=1 GROUP BY w.name ORDER BY w.name`);
  res.json(summary);
});
app.post('/api/equipment', allow(...roleGroups.equipment), async (req, res) => {
  const code = typeof req.body.code === 'string' ? req.body.code.trim() : '';
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  const category = typeof req.body.category === 'string' ? req.body.category.trim() : '';
  const serialNumber = String(req.body.serial_number || '').trim();
  const cost = Number(req.body.purchase_cost ?? 0);
  const warehouseId = req.body.warehouse_id ? Number(req.body.warehouse_id) : null;
  const purchaseDate = isoDate(req.body.purchase_date);
  if (!code || !name || !category) return res.status(400).json({ error: 'Code, name, and category are required' });
  if (!Number.isFinite(cost) || cost < 0) return res.status(400).json({ error: 'Purchase cost must be a non-negative number' });
  if (req.body.purchase_date && !purchaseDate) return res.status(400).json({ error: 'Purchase date must be a valid date' });
  if (warehouseId && !await transactionExists(warehouseId, 'warehouses', 'id')) return res.status(400).json({ error: 'Warehouse not found' });
  try {
    const result = await scalar(`INSERT INTO equipment(code,name,category,serial_number,warehouse_id,purchase_date,purchase_cost,notes)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [code, name, category, serialNumber, warehouseId, purchaseDate || '', cost, String(req.body.notes || '').trim()]);
    await audit(req.user, 'CREATE', 'equipment', result.id, code);
    res.status(201).json({ id: result.id });
  } catch (error) {
    res.status(409).json({ error: error.code === '23505' ? 'An equipment item with this code already exists' : error.message });
  }
});
app.patch('/api/equipment/:id', allow(...roleGroups.equipment), async (req, res) => {
  const id = Number(req.params.id);
  const current = await scalar('SELECT * FROM equipment WHERE id=$1 AND active=1', [id]);
  if (!current) return res.status(404).json({ error: 'Equipment item not found' });
  const code = typeof req.body.code === 'string' ? req.body.code.trim() : '';
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  const category = typeof req.body.category === 'string' ? req.body.category.trim() : '';
  const cost = Number(req.body.purchase_cost ?? 0);
  const warehouseId = req.body.warehouse_id ? Number(req.body.warehouse_id) : null;
  const purchaseDate = isoDate(req.body.purchase_date);
  if (!code || !name || !category) return res.status(400).json({ error: 'Code, name, and category are required' });
  if (!Number.isFinite(cost) || cost < 0) return res.status(400).json({ error: 'Purchase cost must be a non-negative number' });
  if (req.body.purchase_date && !purchaseDate) return res.status(400).json({ error: 'Purchase date must be a valid date' });
  if (warehouseId && !await transactionExists(warehouseId, 'warehouses', 'id')) return res.status(400).json({ error: 'Warehouse not found' });
  try {
    await pool.query(`UPDATE equipment SET code=$1,name=$2,category=$3,serial_number=$4,warehouse_id=$5,
      purchase_date=$6,purchase_cost=$7,notes=$8 WHERE id=$9`,
      [code, name, category, String(req.body.serial_number || '').trim(), warehouseId, purchaseDate || '', cost, String(req.body.notes || '').trim(), id]);
    await audit(req.user, 'UPDATE', 'equipment', id, code);
    res.json({ ok: true });
  } catch (error) {
    res.status(409).json({ error: error.code === '23505' ? 'An equipment item with this code already exists' : error.message });
  }
});
app.delete('/api/equipment/:id', allow(...roleGroups.equipment), async (req, res) => {
  const id = Number(req.params.id);
  const current = await scalar('SELECT * FROM equipment WHERE id=$1 AND active=1', [id]);
  if (!current) return res.status(404).json({ error: 'Equipment item not found' });
  if (current.status === 'ASSIGNED') return res.status(409).json({ error: 'Return the equipment before archiving it' });
  const openMaintenance = await scalar("SELECT 1 FROM equipment_maintenance WHERE equipment_id=$1 AND status='OPEN'", [id]);
  if (openMaintenance) return res.status(409).json({ error: 'Complete the open maintenance record before archiving this equipment' });
  await pool.query('UPDATE equipment SET active=0 WHERE id=$1', [id]);
  await audit(req.user, 'ARCHIVE', 'equipment', id, current.code);
  res.json({ ok: true });
});
app.post('/api/equipment/:id/assign', allow(...roleGroups.equipmentAssign), async (req, res) => {
  const id = Number(req.params.id);
  const assignedTo = typeof req.body.assigned_to === 'string' ? req.body.assigned_to.trim() : '';
  const projectId = req.body.project_id ? Number(req.body.project_id) : null;
  const expectedReturn = isoDate(req.body.expected_return);
  if (!assignedTo) return res.status(400).json({ error: 'Enter who will receive the equipment' });
  if (req.body.expected_return && !expectedReturn) return res.status(400).json({ error: 'Expected return must be a valid date' });
  if (projectId && !await transactionExists(projectId, 'projects', 'id')) return res.status(400).json({ error: 'Project / site not found' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const current = (await client.query('SELECT * FROM equipment WHERE id=$1 AND active=1 FOR UPDATE', [id])).rows[0];
    if (!current) throw Object.assign(new Error('Equipment item not found'), { status: 404 });
    if (current.status !== 'AVAILABLE') throw Object.assign(new Error(`Only available equipment can be assigned (this item is ${current.status.toLowerCase()})`), { status: 409 });
    const assignment = await client.query(`INSERT INTO equipment_assignments(equipment_id,project_id,assigned_to,assigned_by,expected_return,condition_out,notes)
      VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [id, projectId, assignedTo, req.user.id, expectedReturn || '', String(req.body.condition_out || '').trim(), String(req.body.notes || '').trim()]);
    await client.query("UPDATE equipment SET status='ASSIGNED' WHERE id=$1", [id]);
    await client.query('COMMIT');
    await audit(req.user, 'ASSIGN', 'equipment', id, `${assignedTo}${projectId ? ` at project ${projectId}` : ''}`);
    res.status(201).json({ id: assignment.rows[0].id });
  } catch (error) {
    await client.query('ROLLBACK');
    res.status(error.status || 400).json({ error: error.message });
  } finally { client.release(); }
});
app.post('/api/equipment/:id/return', allow(...roleGroups.equipmentAssign), async (req, res) => {
  const id = Number(req.params.id);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const current = (await client.query('SELECT * FROM equipment WHERE id=$1 AND active=1 FOR UPDATE', [id])).rows[0];
    if (!current) throw Object.assign(new Error('Equipment item not found'), { status: 404 });
    const assignment = (await client.query('SELECT * FROM equipment_assignments WHERE equipment_id=$1 AND returned_at IS NULL ORDER BY id DESC LIMIT 1 FOR UPDATE', [id])).rows[0];
    if (!assignment) throw Object.assign(new Error('This equipment is not currently assigned'), { status: 409 });
    const returnNotes = String(req.body.notes || '').trim();
    await client.query(`UPDATE equipment_assignments SET returned_at=NOW(),condition_in=$1,
      notes=CASE WHEN $2='' THEN notes ELSE CONCAT_WS(' | ',NULLIF(notes,''),$2) END WHERE id=$3`,
      [String(req.body.condition_in || '').trim(), returnNotes, assignment.id]);
    await client.query("UPDATE equipment SET status='AVAILABLE' WHERE id=$1", [id]);
    await client.query('COMMIT');
    await audit(req.user, 'RETURN', 'equipment', id, req.body.condition_in || 'Returned to store');
    res.json({ ok: true });
  } catch (error) {
    await client.query('ROLLBACK');
    res.status(error.status || 400).json({ error: error.message });
  } finally { client.release(); }
});
app.post('/api/equipment/:id/maintenance', allow(...roleGroups.equipment), async (req, res) => {
  const id = Number(req.params.id);
  const type = String(req.body.type || 'SERVICE').trim().toUpperCase();
  const description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
  const cost = Number(req.body.cost ?? 0);
  const startedAt = isoDate(req.body.started_at);
  if (!['SERVICE', 'REPAIR', 'INSPECTION'].includes(type)) return res.status(400).json({ error: 'Maintenance type must be service, repair, or inspection' });
  if (!description) return res.status(400).json({ error: 'Describe the maintenance work' });
  if (!Number.isFinite(cost) || cost < 0) return res.status(400).json({ error: 'Maintenance cost must be a non-negative number' });
  if (req.body.started_at && !startedAt) return res.status(400).json({ error: 'Start date must be a valid date' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const current = (await client.query('SELECT * FROM equipment WHERE id=$1 AND active=1 FOR UPDATE', [id])).rows[0];
    if (!current) throw Object.assign(new Error('Equipment item not found'), { status: 404 });
    if (current.status !== 'AVAILABLE') throw Object.assign(new Error(`Only available equipment can be sent for maintenance (this item is ${current.status.toLowerCase()})`), { status: 409 });
    const record = await client.query(`INSERT INTO equipment_maintenance(equipment_id,type,description,vendor,cost,started_at,created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [id, type, description, String(req.body.vendor || '').trim(), cost, startedAt || new Date().toISOString().slice(0, 10), req.user.id]);
    await client.query("UPDATE equipment SET status='MAINTENANCE' WHERE id=$1", [id]);
    await client.query('COMMIT');
    await audit(req.user, 'MAINTENANCE', 'equipment', id, `${type}: ${description}`);
    res.status(201).json({ id: record.rows[0].id });
  } catch (error) {
    await client.query('ROLLBACK');
    res.status(error.status || 400).json({ error: error.message });
  } finally { client.release(); }
});
app.post('/api/equipment/maintenance/:id/complete', allow(...roleGroups.equipment), async (req, res) => {
  const id = Number(req.params.id);
  const completedAt = isoDate(req.body.completed_at) || new Date().toISOString().slice(0, 10);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const record = (await client.query("SELECT * FROM equipment_maintenance WHERE id=$1 AND status='OPEN' FOR UPDATE", [id])).rows[0];
    if (!record) throw Object.assign(new Error('Open maintenance record not found'), { status: 404 });
    await client.query("UPDATE equipment_maintenance SET status='COMPLETED',completed_at=$1 WHERE id=$2", [completedAt, id]);
    const remaining = await client.query("SELECT COUNT(*) count FROM equipment_maintenance WHERE equipment_id=$1 AND status='OPEN'", [record.equipment_id]);
    await client.query(`UPDATE equipment SET status=$1 WHERE id=$2`, [Number(remaining.rows[0].count) ? 'MAINTENANCE' : 'AVAILABLE', record.equipment_id]);
    await client.query('COMMIT');
    await audit(req.user, 'COMPLETE', 'equipment_maintenance', id, `Equipment ${record.equipment_id} maintenance completed`);
    res.json({ ok: true });
  } catch (error) {
    await client.query('ROLLBACK');
    res.status(error.status || 400).json({ error: error.message });
  } finally { client.release(); }
});

app.get('/api/transfers', async (req,res) => res.json(await query(`SELECT st.*,s.name source_name,d.name destination_name,u.username created_by_name,
  STRING_AGG(m.code || ' × ' || ABS(t.quantity), ', ') items
  FROM stock_transfers st JOIN warehouses s ON s.id=st.source_warehouse_id JOIN warehouses d ON d.id=st.destination_warehouse_id
  LEFT JOIN users u ON u.id=st.created_by LEFT JOIN transactions t ON t.transfer_id=st.id AND t.type='TRANSFER_OUT'
  LEFT JOIN materials m ON m.id=t.material_id GROUP BY st.id,s.name,d.name,u.username ORDER BY st.id DESC`)));
app.post('/api/transfers', allow(...roleGroups.inventory), async (req,res) => {
  const {source_warehouse_id,destination_warehouse_id,items} = req.body;
  if (!source_warehouse_id || !destination_warehouse_id || source_warehouse_id===destination_warehouse_id || !Array.isArray(items) || !items.length) return res.status(400).json({error:'Choose different source and destination warehouses and add transfer items'});
  const prepared = items.map(item=>({materialId:Number(item.material_id),quantity:positive(item.quantity)}));
  if (prepared.some(item=>!item.materialId||!item.quantity)) return res.status(400).json({error:'Transfer quantities must be positive'});
  const totals = new Map(); for (const item of prepared) totals.set(item.materialId,(totals.get(item.materialId)||0)+item.quantity);
  for (const [materialId,quantity] of totals) {
    if (!await activeMaterialExists(materialId)) return res.status(400).json({error:`Material ${materialId} not found or inactive`});
    if (await getStock(materialId,source_warehouse_id)<quantity) return res.status(400).json({error:`Insufficient stock for material ${materialId} at the source warehouse`});
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const reference=`TR-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const transfer=await client.query('INSERT INTO stock_transfers(reference,source_warehouse_id,destination_warehouse_id,created_by) VALUES ($1,$2,$3,$4) RETURNING id',
      [reference,source_warehouse_id,destination_warehouse_id,req.user.id]);
    for (const item of prepared) {
      await client.query(`INSERT INTO transactions(material_id,type,quantity,warehouse_id,reference,transfer_id,created_by)
        VALUES ($1,'TRANSFER_OUT',$2,$3,$4,$5,$6),($1,'TRANSFER_IN',$2,$7,$4,$5,$6)`,
        [item.materialId,item.quantity,source_warehouse_id,reference,transfer.rows[0].id,req.user.id,destination_warehouse_id]);
    }
    await client.query('COMMIT');
    await audit(req.user,'TRANSFER','stock_transfer',transfer.rows[0].id,reference);
    res.status(201).json({id:transfer.rows[0].id,reference});
  } catch(error) { await client.query('ROLLBACK'); res.status(400).json({error:error.message}); }
  finally { client.release(); }
});

app.get('/api/purchase-orders', async (req,res) => {
  const orders=await query('SELECT po.*,s.name supplier_name FROM purchase_orders po JOIN suppliers s ON s.id=po.supplier_id ORDER BY po.id DESC');
  for (const order of orders) order.items=await query(`SELECT poi.*,m.code,m.name,m.unit FROM purchase_order_items poi JOIN materials m ON m.id=poi.material_id WHERE poi.purchase_order_id=$1`,[order.id]);
  res.json(orders);
});
app.post('/api/purchase-orders',allow(...roleGroups.procurement),async(req,res)=>{
  const {supplier_id,expected_at,po_box,notes,items}=req.body;
  if (!await transactionExists(supplier_id,'suppliers','id')||!Array.isArray(items)||!items.length) return res.status(400).json({error:'Select a supplier and add at least one item'});
  const prepared=items.map(item=>({materialId:Number(item.material_id),quantity:positive(item.quantity),unitCost:Number(item.unit_cost)}));
  if(prepared.some(item=>!item.materialId||!item.quantity||!Number.isFinite(item.unitCost)||item.unitCost<0)) return res.status(400).json({error:'Order items need valid materials, quantities, and costs'});
  for(const item of prepared) if(!await activeMaterialExists(item.materialId)) return res.status(400).json({error:'One or more order materials do not exist or are inactive'});
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const number=`PO-${new Date().toISOString().slice(0,10).replaceAll('-','')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const order=await client.query('INSERT INTO purchase_orders(number,supplier_id,expected_at,po_box,notes,created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',[number,supplier_id,expected_at||null,String(po_box||'').trim(),notes||'',req.user.id]);
    for(const item of prepared) await client.query('INSERT INTO purchase_order_items(purchase_order_id,material_id,quantity,unit_cost) VALUES ($1,$2,$3,$4)',[order.rows[0].id,item.materialId,item.quantity,item.unitCost]);
    await client.query('COMMIT'); await audit(req.user,'CREATE','purchase_order',order.rows[0].id,number);
    res.status(201).json({id:order.rows[0].id,number});
  }catch(error){await client.query('ROLLBACK');res.status(400).json({error:error.message});}finally{client.release();}
});

app.get('/api/grns',async(req,res)=>res.json(await query(`SELECT grn.*,po.number purchase_order_number,s.name supplier_name,w.name warehouse_name,u.username received_by_name
  FROM goods_received_notes grn JOIN purchase_orders po ON po.id=grn.purchase_order_id JOIN suppliers s ON s.id=po.supplier_id
  JOIN warehouses w ON w.id=grn.warehouse_id LEFT JOIN users u ON u.id=grn.received_by ORDER BY grn.id DESC`)));
app.post('/api/purchase-orders/:id/receive', allow(...roleGroups.inventory), async (req,res) => {
  const orderId=Number(req.params.id),{warehouse_id,items,reference}=req.body;
  if(!await transactionExists(orderId,'purchase_orders','id')||!await transactionExists(warehouse_id,'warehouses','id')||!Array.isArray(items)||!items.length) return res.status(400).json({error:'Choose a valid purchase order, warehouse, and received items'});
  const prepared=items.map(item=>({orderItemId:Number(item.order_item_id),quantity:positive(item.quantity)}));
  if(prepared.some(item=>!item.orderItemId||!item.quantity)) return res.status(400).json({error:'Received quantities must be positive'});
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const order=await client.query('SELECT * FROM purchase_orders WHERE id=$1',[orderId]);
    if(!order.rows[0]||order.rows[0].status==='CLOSED') throw new Error('Purchase order is closed');
    const number=`GRN-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const grn=await client.query('INSERT INTO goods_received_notes(number,purchase_order_id,warehouse_id,received_by,reference) VALUES ($1,$2,$3,$4,$5) RETURNING id',[number,orderId,warehouse_id,req.user.id,reference||'']);
    for(const line of prepared){
      const orderItemResult=await client.query('SELECT * FROM purchase_order_items WHERE id=$1 AND purchase_order_id=$2',[line.orderItemId,orderId]);
      const orderItem=orderItemResult.rows[0];
      if(!orderItem||line.quantity>Number(orderItem.quantity)-Number(orderItem.received_quantity)) throw new Error('Received quantity exceeds the outstanding purchase order quantity');
      await client.query('UPDATE purchase_order_items SET received_quantity=received_quantity+$1 WHERE id=$2',[line.quantity,line.orderItemId]);
      await client.query(`INSERT INTO transactions(material_id,type,quantity,unit_cost,warehouse_id,reference,purchase_order_id,grn_id,created_by)
        VALUES ($1,'IN',$2,$3,$4,$5,$6,$7,$8)`,
        [orderItem.material_id,line.quantity,orderItem.unit_cost,warehouse_id,reference||number,orderId,grn.rows[0].id,req.user.id]);
    }
    const remaining=await client.query('SELECT COUNT(*) count FROM purchase_order_items WHERE purchase_order_id=$1 AND received_quantity<quantity',[orderId]);
    await client.query('UPDATE purchase_orders SET status=$1 WHERE id=$2',[Number(remaining.rows[0].count)?'PARTIAL':'CLOSED',orderId]);
    await client.query('COMMIT');
    await audit(req.user,'RECEIVE','grn',grn.rows[0].id,number);
    res.status(201).json({id:grn.rows[0].id,number});
  }catch(error){await client.query('ROLLBACK');res.status(400).json({error:error.message});}finally{client.release();}
});

app.get('/api/requests',async(req,res)=>{
  const requests=req.user.role==='Site Engineer'
    ? await query(`SELECT mr.*,p.name project_name,u.username requested_by_name FROM material_requests mr JOIN projects p ON p.id=mr.project_id JOIN users u ON u.id=mr.requested_by WHERE mr.requested_by=$1 ORDER BY mr.id DESC`,[req.user.id])
    : await query(`SELECT mr.*,p.name project_name,u.username requested_by_name FROM material_requests mr JOIN projects p ON p.id=mr.project_id JOIN users u ON u.id=mr.requested_by ORDER BY mr.id DESC`);
  // Load every request's items in one round trip instead of one query per
  // request. The old N+1 loop could hold a database connection for seconds on
  // slow/hosted Postgres and starve other API calls.
  if(requests.length){
    const items=await query(`SELECT mri.*,m.code,m.name,m.unit FROM material_request_items mri
      JOIN materials m ON m.id=mri.material_id
      WHERE mri.request_id = ANY($1::int[]) ORDER BY mri.id`,[requests.map(request=>request.id)]);
    const itemsByRequest=new Map();
    for(const item of items){
      if(!itemsByRequest.has(item.request_id)) itemsByRequest.set(item.request_id,[]);
      itemsByRequest.get(item.request_id).push(item);
    }
    for(const request of requests) request.items=itemsByRequest.get(request.id)||[];
  }
  res.json(requests);
});
app.post('/api/requests',allow(...roleGroups.requests),async(req,res)=>{
  const {project_id,notes,items}=req.body;
  if(!await transactionExists(project_id,'projects','id')||!Array.isArray(items)||!items.length) return res.status(400).json({error:'Choose a project/site and add requested materials'});
  const prepared=items.map(item=>({materialId:Number(item.material_id),quantity:positive(item.quantity)}));
  if(prepared.some(item=>!item.materialId||!item.quantity)) return res.status(400).json({error:'Request quantities must be positive'});
  for(const item of prepared) if(!await activeMaterialExists(item.materialId)) return res.status(400).json({error:'One or more requested materials do not exist or are inactive'});
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const number=`MR-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const request=await client.query('INSERT INTO material_requests(number,project_id,requested_by,notes) VALUES ($1,$2,$3,$4) RETURNING id',[number,project_id,req.user.id,notes||'']);
    for(const item of prepared) await client.query('INSERT INTO material_request_items(request_id,material_id,quantity) VALUES ($1,$2,$3)',[request.rows[0].id,item.materialId,item.quantity]);
    await client.query('COMMIT');
    await audit(req.user,'CREATE','material_request',request.rows[0].id,number);
    res.status(201).json({id:request.rows[0].id,number});
  }catch(error){await client.query('ROLLBACK');res.status(400).json({error:error.message});}finally{client.release();}
});
app.patch('/api/requests/:id',allow(...roleGroups.requests),async(req,res)=>{
  const id=Number(req.params.id),{project_id,notes,items}=req.body;
  if(!await transactionExists(project_id,'projects','id')||!Array.isArray(items)||!items.length) return res.status(400).json({error:'Choose a project/site and add requested materials'});
  const prepared=items.map(item=>({materialId:Number(item.material_id),quantity:positive(item.quantity)}));
  if(prepared.some(item=>!item.materialId||!item.quantity)) return res.status(400).json({error:'Request quantities must be positive'});
  for(const item of prepared) if(!await activeMaterialExists(item.materialId)) return res.status(400).json({error:'One or more requested materials do not exist or are inactive'});
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const current=(await client.query('SELECT * FROM material_requests WHERE id=$1 FOR UPDATE',[id])).rows[0];
    if(!current) throw Object.assign(new Error('Material request not found'),{status:404});
    if(req.user.role!=='Admin'&&current.requested_by!==req.user.id) throw Object.assign(new Error('You can only edit your own requests'),{status:403});
    if(current.status!=='PENDING') throw Object.assign(new Error('Only pending requests can be edited'),{status:409});
    await client.query('UPDATE material_requests SET project_id=$1,notes=$2 WHERE id=$3',[project_id,notes||'',id]);
    await client.query('DELETE FROM material_request_items WHERE request_id=$1',[id]);
    for(const item of prepared) await client.query('INSERT INTO material_request_items(request_id,material_id,quantity) VALUES ($1,$2,$3)',[id,item.materialId,item.quantity]);
    await client.query('COMMIT');
    await audit(req.user,'UPDATE','material_request',id,current.number);
    res.json({ok:true});
  }catch(error){await client.query('ROLLBACK');res.status(error.status||400).json({error:error.message});}finally{client.release();}
});
app.delete('/api/requests/:id',allow(...roleGroups.requests),async(req,res)=>{
  const id=Number(req.params.id);
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const current=(await client.query('SELECT * FROM material_requests WHERE id=$1 FOR UPDATE',[id])).rows[0];
    if(!current) throw Object.assign(new Error('Material request not found'),{status:404});
    if(req.user.role!=='Admin'&&current.requested_by!==req.user.id) throw Object.assign(new Error('You can only delete your own requests'),{status:403});
    if(!['PENDING','REJECTED'].includes(current.status)) throw Object.assign(new Error('Only pending or rejected requests can be deleted'),{status:409});
    await client.query('DELETE FROM material_requests WHERE id=$1',[id]);
    await client.query('COMMIT');
    await audit(req.user,'DELETE','material_request',id,current.number);
    res.json({ok:true});
  }catch(error){await client.query('ROLLBACK');res.status(error.status||400).json({error:error.message});}finally{client.release();}
});
app.post('/api/requests/:id/approve',allow(...roleGroups.approvals),async(req,res)=>{
  const id=Number(req.params.id);
  const result=await pool.query("UPDATE material_requests SET status='APPROVED' WHERE id=$1 AND status='PENDING'",[id]);
  if(!result.rowCount) return res.status(409).json({error:'Only pending requests can be approved'});
  await audit(req.user,'APPROVE','material_request',id);res.json({ok:true});
});
app.post('/api/requests/:id/reject',allow(...roleGroups.approvals),async(req,res)=>{
  const id=Number(req.params.id);
  const result=await pool.query("UPDATE material_requests SET status='REJECTED' WHERE id=$1 AND status='PENDING'",[id]);
  if(!result.rowCount) return res.status(409).json({error:'Only pending requests can be rejected'});
  await audit(req.user,'REJECT','material_request',id);res.json({ok:true});
});
app.post('/api/requests/:id/issue',allow(...roleGroups.inventory),async(req,res)=>{
  const requestId=Number(req.params.id),warehouseId=Number(req.body.warehouse_id);
  if(!await transactionExists(warehouseId,'warehouses','id')) return res.status(400).json({error:'Select a valid warehouse'});
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const requestResult=await client.query("SELECT * FROM material_requests WHERE id=$1 AND status='APPROVED'",[requestId]);
    if(!requestResult.rows[0]) throw new Error('Only approved requests can be issued');
    const request=requestResult.rows[0];
    const items=await client.query('SELECT * FROM material_request_items WHERE request_id=$1',[requestId]);
    const totals=new Map();
    for(const item of items.rows) totals.set(item.material_id,(totals.get(item.material_id)||0)+Number(item.quantity));
    for(const [materialId,quantity] of totals){
      // Use the transaction client, not the shared pool. Requesting another pool
      // connection while this transaction holds one deadlocks on serverless
      // instances where the pool only has a single connection, which surfaced as
      // "timeout exceeded when trying to connect" when issuing a request.
      const stock=(await client.query(`SELECT COALESCE(SUM(CASE WHEN type IN ('IN','RETURN','TRANSFER_IN') THEN quantity
        WHEN type IN ('OUT','TRANSFER_OUT') THEN -quantity WHEN type='ADJUSTMENT' THEN quantity ELSE 0 END),0) stock
        FROM transactions WHERE material_id=$1 AND warehouse_id=$2`,[materialId,warehouseId])).rows[0];
      if(Number(stock.stock)<quantity) throw new Error(`Insufficient warehouse stock for material ${materialId}`);
    }
    for(const item of items.rows) await client.query(`INSERT INTO transactions(material_id,type,quantity,warehouse_id,project_id,reference,request_id,created_by)
      VALUES ($1,'OUT',$2,$3,$4,$5,$6,$7)`,[item.material_id,item.quantity,warehouseId,request.project_id,request.number,requestId,req.user.id]);
    await client.query("UPDATE material_requests SET status='ISSUED' WHERE id=$1",[requestId]);
    await client.query('COMMIT');
    await audit(req.user,'ISSUE','material_request',requestId,request.number);
    res.json({ok:true});
  }catch(error){await client.query('ROLLBACK');res.status(400).json({error:error.message});}finally{client.release();}
});

app.get('/api/reports/usage',async(req,res)=>res.json(await query(`SELECT m.id,m.code,m.name,m.category,m.unit,
  COALESCE(SUM(CASE WHEN t.type='OUT' THEN t.quantity WHEN t.type='RETURN' THEN -t.quantity ELSE 0 END),0) used,
  COALESCE(SUM(CASE WHEN t.type='IN' THEN t.quantity ELSE 0 END),0) received,
  COALESCE(SUM(CASE WHEN t.type='OUT' THEN t.quantity*t.unit_cost WHEN t.type='RETURN' THEN -t.quantity*t.unit_cost ELSE 0 END),0) usage_value
  FROM materials m LEFT JOIN transactions t ON t.material_id=m.id GROUP BY m.id ORDER BY used DESC,m.name`)));
app.get('/api/reports/consumption',async(req,res)=>res.json(await query(`SELECT (t.created_at::date)::text AS "day",m.code,m.name,m.unit,p.name project_name,
  SUM(CASE WHEN t.type='OUT' THEN t.quantity WHEN t.type='RETURN' THEN -t.quantity ELSE 0 END) consumed
  FROM transactions t JOIN materials m ON m.id=t.material_id LEFT JOIN projects p ON p.id=t.project_id
  WHERE t.type IN ('OUT','RETURN') GROUP BY t.created_at::date,m.id,m.code,m.name,m.unit,p.name ORDER BY "day" DESC,m.name`)));
app.get('/api/reports/period',async(req,res)=>{
  const period=req.query.period;
  const expressions={daily:'created_at::date',weekly:"to_char(created_at,'IYYY-IW')",monthly:"to_char(created_at,'YYYY-MM')",yearly:"to_char(created_at,'YYYY')" };
  if(!expressions[period]) return res.status(400).json({error:'Period must be daily, weekly, monthly, or yearly'});
  const expression=expressions[period];
  res.json(await query(`SELECT ${expression}::text period,
    SUM(CASE WHEN type='IN' THEN quantity ELSE 0 END) received,SUM(CASE WHEN type='OUT' THEN quantity ELSE 0 END) issued,
    SUM(CASE WHEN type='RETURN' THEN quantity ELSE 0 END) returned,SUM(CASE WHEN type='ADJUSTMENT' THEN quantity ELSE 0 END) adjusted,
    SUM(CASE WHEN type='OUT' THEN quantity*unit_cost ELSE 0 END) issued_value,COUNT(*) transaction_count
    FROM transactions GROUP BY ${expression} ORDER BY period DESC`));
});

app.get('/api/users',allow('Admin'),async(req,res)=>res.json(await query('SELECT id,username,role,active,created_at FROM users ORDER BY username')));
app.post('/api/users',allow('Admin'),async(req,res)=>{
  const {username,password,role}=req.body;
  if(typeof username!== 'string'||!/^[a-zA-Z0-9._-]{3,40}$/.test(username.trim())||typeof password!== 'string'||password.length<3||!roles.includes(role)) return res.status(400).json({error:'Provide a valid username, a password of at least 3 characters, and a listed role'});
  try{const result=await scalar('INSERT INTO users(username,password_hash,role) VALUES ($1,$2,$3) RETURNING id',[username.trim(),hashPassword(password),role]);await audit(req.user,'CREATE','user',result.id,`${username.trim()} (${role})`);res.status(201).json({id:result.id});}catch(error){res.status(409).json({error:error.message});}
});
app.patch('/api/users/:id',allow('Admin'),async(req,res)=>{
  const userId=Number(req.params.id),{role,active}=req.body;
  if(role!==undefined&&!roles.includes(role)) return res.status(400).json({error:'Invalid user role'});
  if(active!==undefined&&![true,false,0,1].includes(active)) return res.status(400).json({error:'Active must be true or false'});
  const current=await scalar('SELECT * FROM users WHERE id=$1',[userId]);if(!current) return res.status(404).json({error:'User not found'});
  const nextRole=role??current.role,nextActive=active===undefined?current.active:Number(Boolean(active));
  if(current.role==='Admin'&&current.active&&(nextRole!== 'Admin'||!nextActive)){const admins=await scalar("SELECT COUNT(*) count FROM users WHERE role='Admin' AND active=1");if(Number(admins.count)<2)return res.status(409).json({error:'The last active administrator cannot be disabled or demoted'});}
  await pool.query('UPDATE users SET role=$1,active=$2 WHERE id=$3',[nextRole,nextActive,userId]);
  await audit(req.user,'UPDATE','user',userId,`${current.role} -> ${nextRole}; active=${nextActive}`);
  res.json({ok:true});
});
app.get('/api/audit',allow('Admin','Manager'),async(req,res)=>{
  const limit=Math.min(500,Math.max(1,Number(req.query.limit)||200));
  res.json(await query('SELECT * FROM audit_logs ORDER BY id DESC LIMIT $1',[limit]));
});

app.use((error,req,res,next)=>{
  console.error(error); if(res.headersSent)return next(error);
  const status=Number.isInteger(error.status)&&error.status>=400&&error.status<=599?error.status:500;
  res.status(status).json({error:error.message||'Unexpected server error'});
});

export default app;

if (!process.env.VERCEL) {
  ensureDatabase().then(() => {
    const port=Number(process.env.PORT)||4000;
    app.listen(port,()=>console.log(`API running on http://localhost:${port}`));
  }).catch(error=>{console.error('Database initialization failed:',error);process.exit(1);});
}
