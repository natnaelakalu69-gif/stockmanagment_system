import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  AlertTriangle, ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, BarChart3,
  Boxes, Building2, CalendarClock, CircleCheckBig, ClipboardList, FileText, Hammer,
  HardHat, History, LayoutDashboard, LogOut, MapPin, Package, Plus, Printer, RefreshCw,
  Search, Settings, Truck, Undo2, Users, Wrench,
} from 'lucide-react';
import './modules.css';
import './style.css';
import './responsive.css';
import './print.css';

const API = import.meta.env.VITE_API_URL || '/api';
const PAGE_SIZE = 8;
const roles = ['Admin', 'Storekeeper', 'Site Engineer', 'Procurement', 'Manager'];
const roleAccess = {
  Dashboard: roles,
  Materials: roles,
  'Tools & Equipment': roles,
  Categories: ['Admin', 'Storekeeper', 'Procurement'],
  'Stock In': ['Admin', 'Storekeeper'],
  'Stock Out': ['Admin', 'Storekeeper'],
  Transfer: ['Admin', 'Storekeeper'],
  Adjustment: ['Admin', 'Storekeeper'],
  'Stock Return': ['Admin', 'Storekeeper'],
  'Projects / Sites': roles,
  Warehouses: roles,
  Suppliers: roles,
  'Purchase Orders': roles,
  GRNs: roles,
  'Material Requests': roles,
  'Daily Consumption': roles,
  Reports: roles,
  'Stock Valuation': roles,
  'Low Stock Alerts': roles,
  'Transaction History': roles,
  'User Management': ['Admin'],
  'Audit Log': ['Admin', 'Manager'],
};

async function api(path, options = {}) {
  const headers = { ...options.headers };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.auth !== false) {
    const token = localStorage.getItem('constructionInventoryToken');
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  const response = await fetch(API + path, { ...options, headers });
  if (response.status === 204) return null;
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error || `Request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return result;
}

// Fire a limited number of requests at once. Loading every dashboard endpoint
// in parallel could exhaust the server's database pool and cause the first
// requests to wait until the connection timeout elapsed.
async function mapWithConcurrency(items, limit, mapper) {
  const results = new Array(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await mapper(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

function usePagination(rows) {
  const [page, setPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  return {
    pageRows: rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    controls: <Pagination total={rows.length} page={currentPage} pageCount={pageCount} onChange={setPage} />,
  };
}

function Pagination({ total, page, pageCount, onChange }) {
  const firstItem = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const lastItem = Math.min(page * PAGE_SIZE, total);
  return (
    <nav className="pagination" aria-label="List pages">
      <span>Showing {firstItem}–{lastItem} of {total}</span>
      <div>
        <button type="button" disabled={page === 1} onClick={() => onChange(page - 1)}>Previous</button>
        <span>Page {page} of {pageCount}</span>
        <button type="button" disabled={page === pageCount} onClick={() => onChange(page + 1)}>Next</button>
      </div>
    </nav>
  );
}

function App() {
  const [authState, setAuthState] = useState('loading');
  const [user, setUser] = useState(null);
  const [page, setPage] = useState('Dashboard');
  const [serviceError, setServiceError] = useState('');
  const [data, setData] = useState(null);
  const [materials, setMaterials] = useState([]);
  const [equipment, setEquipment] = useState([]);
  const [equipmentAssignments, setEquipmentAssignments] = useState([]);
  const [equipmentMaintenance, setEquipmentMaintenance] = useState([]);
  const [equipmentSummary, setEquipmentSummary] = useState(null);
  const [categories, setCategories] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [projects, setProjects] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [purchaseOrders, setPurchaseOrders] = useState([]);
  const [grns, setGrns] = useState([]);
  const [requests, setRequests] = useState([]);
  const [transfers, setTransfers] = useState([]);
  const [usage, setUsage] = useState([]);
  const [users, setUsers] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [printDate, setPrintDate] = useState(() => new Date().toLocaleString());
  const refreshInFlight = useRef(false);

  const refreshData = async (activeUser = user) => {
    if (refreshInFlight.current) return;
    refreshInFlight.current = true;
    setRefreshing(true);
    try {
      const paths = [
        '/dashboard', '/materials', '/transactions', '/projects', '/warehouses',
        '/suppliers', '/purchase-orders', '/grns', '/requests', '/transfers', '/reports/usage',
        '/categories', '/equipment', '/equipment/assignments', '/equipment/maintenance', '/equipment/summary',
      ];
      const results = await mapWithConcurrency(paths, 4, (path) => api(path));
      setData(results[0]);
      setMaterials(results[1]);
      setTransactions(results[2]);
      setProjects(results[3]);
      setWarehouses(results[4]);
      setSuppliers(results[5]);
      setPurchaseOrders(results[6]);
      setGrns(results[7]);
      setRequests(results[8]);
      setTransfers(results[9]);
      setUsage(results[10]);
      setCategories(results[11]);
      setEquipment(results[12]);
      setEquipmentAssignments(results[13]);
      setEquipmentMaintenance(results[14]);
      setEquipmentSummary(results[15]);
      if (activeUser?.role === 'Admin') setUsers(await api('/users'));
      else setUsers([]);
      if (['Admin', 'Manager'].includes(activeUser?.role)) setAuditLogs(await api('/audit'));
      else setAuditLogs([]);
      setServiceError('');
    } catch (error) {
      setServiceError(error.message);
      if (error.status === 401) {
        localStorage.removeItem('constructionInventoryToken');
        setUser(null);
        setAuthState('login');
      }
    } finally {
      refreshInFlight.current = false;
      setRefreshing(false);
    }
  };

  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const status = await api('/auth/status', { auth: false });
        if (!active) return;
        if (status.setupRequired) {
          setAuthState('setup');
          return;
        }
        const token = localStorage.getItem('constructionInventoryToken');
        if (!token) {
          setAuthState('login');
          return;
        }
        const session = await api('/auth/me');
        if (!active) return;
        setUser(session.user);
        localStorage.setItem('constructionInventoryUserRole', session.user.role);
        setAuthState('ready');
        await refreshData(session.user);
      } catch (error) {
        if (active) {
          if (error.status === 401) {
            localStorage.removeItem('constructionInventoryToken');
            localStorage.removeItem('constructionInventoryUserRole');
            setAuthState('login');
          } else {
            setServiceError(error.message);
            setAuthState('error');
          }
        }
      }
    }
    initialize();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (authState === 'ready' && user && !roleAccess[page]?.includes(user.role)) setPage('Dashboard');
  }, [authState, page, user]);

  useEffect(() => {
    const updatePrintDate = () => setPrintDate(new Date().toLocaleString());
    window.addEventListener('beforeprint', updatePrintDate);
    return () => window.removeEventListener('beforeprint', updatePrintDate);
  }, []);

  async function acceptSession(session) {
    localStorage.setItem('constructionInventoryToken', session.token);
    localStorage.setItem('constructionInventoryUserRole', session.user.role);
    setUser(session.user);
    setPage('Dashboard');
    setAuthState('ready');
    setServiceError('');
    await refreshData(session.user);
  }

  async function logout() {
    try {
      await api('/auth/logout', { method: 'POST' });
    } finally {
      localStorage.removeItem('constructionInventoryToken');
      localStorage.removeItem('constructionInventoryUserRole');
      setUser(null);
      setData(null);
      setPage('Dashboard');
      setAuthState('login');
    }
  }

  function printPage() {
    setPrintDate(new Date().toLocaleString());
    window.requestAnimationFrame(() => window.print());
  }

  if (authState === 'loading') return <div className="loading">Loading inventory system…</div>;
  if (authState === 'setup' || authState === 'login' || authState === 'error') {
    return <AuthPage mode={authState} error={serviceError} onSuccess={acceptSession} onRetry={() => window.location.reload()} />;
  }
  if (!data) return <div className="loading">{serviceError || 'Loading dashboard…'} <button onClick={() => refreshData()}>Retry</button></div>;

  const nav = [
    ['Dashboard', LayoutDashboard], ['Materials', Boxes], ['Tools & Equipment', Wrench],
    ['Stock In', ArrowDownToLine], ['Stock Out', ArrowUpFromLine],
    ['Transfer', ArrowLeftRight], ['Adjustment', Settings], ['Stock Return', RefreshCw],
    ['Projects / Sites', MapPin], ['Warehouses', Building2], ['Suppliers', Truck],
    ['Purchase Orders', ClipboardList], ['GRNs', FileText], ['Material Requests', Package],
    ['Daily Consumption', BarChart3], ['Reports', BarChart3], ['Stock Valuation', Boxes],
    ['Low Stock Alerts', AlertTriangle], ['Transaction History', History],
    ...(user.role === 'Admin' ? [['User Management', Users]] : []),
    ...(['Admin', 'Manager'].includes(user.role) ? [['Audit Log', History]] : []),
  ].filter(([name]) => roleAccess[name].includes(user.role));

  const filteredMaterials = materials.filter((material) =>
    `${material.name} ${material.code} ${material.category}`.toLowerCase().includes(search.toLowerCase()),
  );
  const pageProps = {
    api, user, data, materials: filteredMaterials, allMaterials: materials, categories, transactions,
    projects, warehouses, suppliers, purchaseOrders, grns, requests, transfers, usage,
    equipment, equipmentAssignments, equipmentMaintenance, equipmentSummary,
    users, auditLogs, refresh: () => refreshData(user),
  };

  return (
    <div className="app">
      <aside>
        <div className="brand"><Package /><span>Construction Stock</span></div>
        <div className="small">BUILDING MATERIAL MANAGEMENT</div>
        {nav.map(([name, Icon]) => (
          <button key={name} className={page === name ? 'active' : ''} onClick={() => setPage(name)}>
            <Icon size={18} />{name}
          </button>
        ))}
        <div className="sidefoot">{user.username}<br /><b>{user.role}</b><button onClick={logout}><LogOut size={14} /> Sign out</button></div>
      </aside>
      <main>
        <div className="print-only print-banner">
          <div><b>Construction Stock</b><small>Material, tool, equipment &amp; warehouse control</small></div>
          <div><b>{page}</b><small>{printDate} · {user.username} ({user.role})</small></div>
        </div>
        <header>
          <div><h1>{page}</h1><p>Construction Building Material Stock Control and Management System</p></div>
          <div className="actions">
            <span className="user-chip">{user.username} · {user.role}</span>
            <button className="icon refresh-button" aria-label="Refresh data" title="Refresh data" disabled={refreshing} onClick={() => refreshData(user)}><RefreshCw size={17} className={refreshing ? 'spin' : ''} /><span>{refreshing ? 'Refreshing…' : 'Refresh'}</span></button>
            <button className="icon print-button" aria-label="Print current page" title="Print mode" onClick={printPage}><Printer size={17} /><span>Print</span></button>
            <button className="icon" aria-label="Sign out" title="Sign out" onClick={logout}><LogOut size={17} /></button>
          </div>
        </header>
        {serviceError && <div className="panel error-message" role="alert">{serviceError}</div>}
        <PageContent page={page} props={pageProps} setPage={setPage} search={search} setSearch={setSearch} />
      </main>
    </div>
  );
}

function AuthPage({ mode, error: serviceError, onSuccess, onRetry }) {
  const setup = mode === 'setup';
  const [form, setForm] = useState(() => setup
    ? { username: import.meta.env.DEV ? 'admin' : '', password: import.meta.env.DEV ? '123' : '', confirm: import.meta.env.DEV ? '123' : '', setupKey: '' }
    : { username: '', password: '', confirm: '', setupKey: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setError('');
    if (setup && form.password !== form.confirm) return setError('Passwords do not match');
    setSaving(true);
    try {
      const session = await api(setup ? '/auth/setup' : '/auth/login', {
        method: 'POST',
        auth: false,
        headers: setup && form.setupKey
          ? { 'X-Initial-Admin-Setup-Key': form.setupKey }
          : {},
        body: JSON.stringify({ username: form.username, password: form.password }),
      });
      await onSuccess(session);
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="auth-shell">
      <form className="auth-card" onSubmit={submit}>
        <div className="auth-brand"><Package size={28} /><span>Construction Inventory</span></div>
        <h1>{mode === 'error' ? 'Service unavailable' : setup ? 'Set up administrator' : 'Sign in'}</h1>
        <p>{setup ? 'Create the first administrator account.' : 'Sign in to manage building materials and stock.'}</p>
        {mode === 'error' ? <>
          <div className="form-error">{serviceError}</div>
          <button type="button" className="primary" onClick={onRetry}>Retry connection</button>
        </> : <>
          {serviceError && <div className="form-error">{serviceError}</div>}
          <label>Username<input required autoComplete="username" value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} /></label>
          <label>Password<input required type="password" autoComplete={setup ? 'new-password' : 'current-password'} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /></label>
          {setup && <>
            <label>Confirm password<input required type="password" autoComplete="new-password" value={form.confirm} onChange={(event) => setForm({ ...form, confirm: event.target.value })} /></label>
            <label>Deployment setup key (Vercel)<input type="password" autoComplete="off" value={form.setupKey} onChange={(event) => setForm({ ...form, setupKey: event.target.value })} /></label>
            <small>Use at least 3 characters. Enter the deployment setup key when prompted for Vercel setup.</small>
          </>}
          {error && <div className="form-error" role="alert">{error}</div>}
          <button className="primary" disabled={saving}>{saving ? 'Please wait…' : setup ? 'Create administrator' : 'Sign in'}</button>
        </>}
      </form>
    </div>
  );
}

function PageContent({ page, props, setPage, search, setSearch }) {
  const { data, user } = props;
  switch (page) {
    case 'Dashboard': return <Dashboard data={data} transactions={props.transactions} transfers={props.transfers} usage={props.usage} equipment={props.equipment} equipmentAssignments={props.equipmentAssignments} equipmentMaintenance={props.equipmentMaintenance} setPage={setPage} />;
    case 'Materials': return <Materials rows={props.materials} allMaterials={props.allMaterials} search={search} setSearch={setSearch} {...props} />;
    case 'Tools & Equipment': return <EquipmentScreen {...props} />;
    case 'Categories': return <Categories api={props.api} categories={props.categories} refresh={props.refresh} />;
    case 'Stock In': return <StockMovement type="IN" {...props} />;
    case 'Stock Out': return <StockMovement type="OUT" {...props} />;
    case 'Transfer': return <TransferScreen {...props} />;
    case 'Adjustment': return <AdjustmentScreen {...props} />;
    case 'Stock Return': return <ReturnScreen {...props} />;
    case 'Projects / Sites': return <EntityScreen title="Projects / Construction Sites" rows={props.projects} endpoint="/projects" fields={['name', 'location', 'status']} allowCreate={['Admin', 'Manager', 'Site Engineer'].includes(user.role)} allowManage={user.role === 'Admin'} {...props} />;
    case 'Warehouses': return <EntityScreen title="Warehouses" rows={props.warehouses} endpoint="/warehouses" fields={['name', 'location']} allowCreate={['Admin', 'Storekeeper'].includes(user.role)} allowManage={user.role === 'Admin'} {...props} />;
    case 'Suppliers': return <Suppliers {...props} />;
    case 'Purchase Orders': return <PurchaseOrders {...props} />;
    case 'GRNs': return <GRNs {...props} />;
    case 'Material Requests': return <MaterialRequests {...props} />;
    case 'Daily Consumption': return <DailyConsumption {...props} />;
    case 'Reports': return <Reports {...props} />;
    case 'Stock Valuation': return <StockValuation {...props} />;
    case 'Low Stock Alerts': return <LowStock rows={data.materials.filter((material) => material.stock <= material.min_stock)} />;
    case 'Transaction History': return <Transactions rows={props.transactions} />;
    case 'User Management': return <UserManagement {...props} />;
    case 'Audit Log': return <AuditLog rows={props.auditLogs} />;
    default: return <div className="panel">Choose a module from the navigation.</div>;
  }
}

function Dashboard({ data, transactions = [], transfers = [], usage = [], equipment = [], equipmentMaintenance = [], setPage }) {
  const [activityType, setActivityType] = useState('ALL');
  const materials = data.materials || [];
  const money = (value) => `ETB ${Math.round(value).toLocaleString()}`;
  const dayKey = (value) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  };

  const days = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  for (let offset = 6; offset >= 0; offset -= 1) {
    const date = new Date(today);
    date.setDate(today.getDate() - offset);
    days.push({ key: dayKey(date), label: date.toLocaleDateString(undefined, { weekday: 'short' }), in: 0, out: 0 });
  }
  const dayIndex = new Map(days.map((day) => [day.key, day]));
  for (const transaction of transactions) {
    const day = dayIndex.get(dayKey(transaction.created_at));
    if (!day) continue;
    const value = Number(transaction.quantity) * Number(transaction.unit_cost || 0);
    if (transaction.type === 'IN') day.in += value;
    else if (transaction.type === 'OUT') day.out += value;
  }
  const maxDay = Math.max(1, ...days.flatMap((day) => [day.in, day.out]));

  const topUsed = [...usage].filter((item) => Number(item.used) > 0).sort((a, b) => Number(b.used) - Number(a.used)).slice(0, 6);
  const maxUsed = Math.max(1, ...topUsed.map((item) => Number(item.used)));
  const inStock = materials.filter((material) => Number(material.stock) > Number(material.min_stock)).length;
  const lowStock = materials.length - inStock;
  const health = materials.length ? Math.round((inStock / materials.length) * 100) : 0;
  const equipmentTotal = data.equipmentTotal ?? equipment.length;
  const equipmentAvailable = data.equipmentAvailable ?? equipment.filter((item) => item.status === 'AVAILABLE').length;
  const equipmentAssigned = data.equipmentAssigned ?? equipment.filter((item) => item.status === 'ASSIGNED').length;
  const equipmentInMaintenance = data.equipmentMaintenance ?? equipment.filter((item) => item.status === 'MAINTENANCE').length;
  const equipmentOverdue = data.equipmentOverdue ?? equipment.filter((item) => Number(item.overdue)).length;
  const openMaintenance = equipmentMaintenance.filter((item) => item.status === 'OPEN').length;
  const equipmentWatch = equipment
    .filter((item) => Number(item.overdue) || item.status === 'ASSIGNED' || item.status === 'MAINTENANCE')
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || String(a.name).localeCompare(String(b.name)))
    .slice(0, 6);
  const activity = [
    ...transactions.filter((row) => row.type === 'IN' || row.type === 'OUT').map((row) => ({
      id: `transaction-${row.id}`,
      created_at: row.created_at,
      type: row.type,
      material: `${row.code} — ${row.name}`,
      quantity: `${Math.abs(Number(row.quantity)).toLocaleString()} ${row.unit}`,
      location: row.warehouse_name || '—',
      reference: row.reference || '—',
    })),
    ...transfers.map((row) => ({
      id: `transfer-${row.id}`,
      created_at: row.created_at,
      type: 'TRANSFER',
      material: row.items || '—',
      quantity: '—',
      location: `${row.source_name} → ${row.destination_name}`,
      reference: row.reference || '—',
    })),
  ].filter((row) => activityType === 'ALL' || row.type === activityType)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  const { pageRows: activityRows, controls: activityControls } = usePagination(activity);

  return (
    <>
      <section className="cards">
        <Card title="Total Materials" value={data.totalMaterials} icon={<Boxes />} />
        <Card title="Stock Value" value={`ETB ${Math.round(data.stockValue).toLocaleString()}`} icon={<Package />} />
        <Card title="Transactions" value={data.totalTransactions} icon={<RefreshCw />} />
        <Card title="Low Stock" value={data.lowStock} danger icon={<AlertTriangle />} />
      </section>

      <section className="cards">
        <Card title="Tools & Equipment" value={equipmentTotal} icon={<Wrench />} />
        <Card title="Available Units" value={equipmentAvailable} icon={<Hammer />} />
        <Card title="Assigned Out" value={equipmentAssigned} icon={<HardHat />} />
        <Card title="In Maintenance" value={equipmentInMaintenance} icon={<Settings />} />
        <Card title="Overdue Returns" value={equipmentOverdue} danger icon={<CalendarClock />} />
      </section>

      <section className="analytics-grid">
        <div className="panel">
          <div className="pt"><h2>Tools & Equipment Watchlist</h2><button onClick={() => setPage('Tools & Equipment')}>Open register</button></div>
          {equipmentWatch.length ? (
            <div className="watch-list">
              {equipmentWatch.map((item) => (
                <div className="watch-row" key={item.id}>
                  <div><b>{item.code} — {item.name}</b><small>{item.project_name || item.warehouse_name || 'No location set'}{item.assigned_to ? ` · ${item.assigned_to}` : ''}</small></div>
                  <span className={`badge ${Number(item.overdue) ? 'bad' : item.status === 'MAINTENANCE' ? 'warn' : 'ok'}`}>
                    {Number(item.overdue) ? 'Overdue return' : item.status === 'MAINTENANCE' ? 'Maintenance' : 'Assigned'}
                  </span>
                </div>
              ))}
            </div>
          ) : <p className="empty-note">Every tool and equipment item is available in the warehouse.</p>}
          {openMaintenance > 0 && <p className="watch-note">{openMaintenance} open maintenance {openMaintenance === 1 ? 'record' : 'records'} across the equipment register.</p>}
        </div>
        <div className="panel">
          <h2>Equipment Availability</h2>
          <div className="health-total">{equipmentTotal ? Math.round((equipmentAvailable / equipmentTotal) * 100) : 0}%<small>of tools and equipment are available for issue</small></div>
          <div className="health-bar"><div className="health-fill" style={{ width: `${equipmentTotal ? (equipmentAvailable / equipmentTotal) * 100 : 0}%` }} /></div>
          <div className="health-stats">
            <span><b>{equipmentAvailable}</b> Available</span>
            <span><b>{equipmentAssigned}</b> Assigned</span>
            <span><b className={equipmentOverdue ? 'danger-text' : ''}>{equipmentOverdue}</b> Overdue</span>
          </div>
          <button className="health-link" onClick={() => setPage('Tools & Equipment')}>Monitor equipment</button>
        </div>
      </section>

      <section className="analytics-grid">
        <div className="panel">
          <h2>Stock Movement — Last 7 Days</h2>
          <div className="trend-chart">
            {days.map((day) => (
              <div className="trend-col" key={day.key}>
                <div className="trend-bars" title={`${day.label}: in ${money(day.in)}, out ${money(day.out)}`}>
                  <div className="trend-bar in" style={{ height: `${(day.in / maxDay) * 100}%` }} />
                  <div className="trend-bar out" style={{ height: `${(day.out / maxDay) * 100}%` }} />
                </div>
                <span className="trend-day">{day.label}</span>
              </div>
            ))}
          </div>
          <div className="legend"><span><i className="in" />Stock in</span><span><i className="out" />Stock out</span></div>
        </div>
      </section>

      <section className="panel">
        <div className="toolbar">
          <h2>Recent Stock Activity</h2>
          <Select
            label="Filter activity"
            value={activityType}
            onChange={setActivityType}
            options={[
              { value: 'ALL', label: 'All activity' },
              { value: 'IN', label: 'Stock in' },
              { value: 'OUT', label: 'Stock out' },
              { value: 'TRANSFER', label: 'Transfers' },
            ]}
          />
        </div>
        <div className="tablewrap"><table>
          <thead><tr><th>Date</th><th>Activity</th><th>Material / Items</th><th>Quantity</th><th>Warehouse / Route</th><th>Reference</th></tr></thead>
          <tbody>{activityRows.map((row) => (
            <tr key={row.id}>
              <td>{row.created_at}</td>
              <td>{row.type === 'IN' ? 'Stock in' : row.type === 'OUT' ? 'Stock out' : 'Transfer'}</td>
              <td>{row.material}</td>
              <td>{row.quantity}</td>
              <td>{row.location}</td>
              <td>{row.reference}</td>
            </tr>
          ))}</tbody>
        </table>
        {!activity.length && <p className="empty-state">No stock activity to display.</p>}
        </div>
        {activityControls}
      </section>

      <section className="analytics-grid">
        <div className="panel">
          <div className="pt"><h2>Top Used Materials</h2><button onClick={() => setPage('Reports')}>View reports</button></div>
          {topUsed.length ? (
            <div className="bar-list">
              {topUsed.map((item) => (
                <div className="bar-row" key={item.id}>
                  <span className="bar-label" title={`${item.code} — ${item.name}`}>{item.name}</span>
                  <div className="bar-track"><div className="bar-fill orange" style={{ width: `${(Number(item.used) / maxUsed) * 100}%` }} /></div>
                  <span className="bar-value">{Number(item.used).toLocaleString()} {item.unit}</span>
                </div>
              ))}
            </div>
          ) : <p className="empty-note">No materials issued yet.</p>}
        </div>

        <div className="panel">
          <h2>Inventory Health</h2>
          <div className="health-total">{health}%<small>of materials are above minimum stock</small></div>
          <div className="health-bar"><div className="health-fill" style={{ width: `${health}%` }} /></div>
          <div className="health-stats">
            <span><b>{inStock}</b> In stock</span>
            <span><b className="danger-text">{lowStock}</b> Low stock</span>
            <span><b>{materials.length}</b> Total</span>
          </div>
          <button className="health-link" onClick={() => setPage('Low Stock Alerts')}>Review low stock</button>
        </div>
      </section>

      <section className="grid">
        <div className="panel"><div className="pt"><h2>Current Stock</h2><button onClick={() => setPage('Materials')}>View all</button></div><Table rows={data.materials.slice(0, 8)} material paginate={false} /></div>
        <div className="panel"><h2>Low-stock Alerts</h2>
          {data.materials.filter((item) => item.stock <= item.min_stock).slice(0, 8).map((item) => (
            <div className="alert" key={item.id}><AlertTriangle size={16} /><div><b>{item.name}</b><small>{item.stock} {item.unit} remaining · minimum {item.min_stock}</small></div></div>
          ))}
        </div>
      </section>
    </>
  );
}

function Card({ title, value, icon, danger }) {
  return <div className="card"><div className={`ico ${danger ? 'danger' : ''}`}>{icon}</div><div><span>{title}</span><strong>{value}</strong></div></div>;
}

function Categories({ api: client, categories, refresh }) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function addCategory(event) {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      await client('/categories', { method: 'POST', body: JSON.stringify({ name }) });
      setName('');
      await refresh();
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setSaving(false);
    }
  }

  async function removeCategory(category) {
    if (!window.confirm(`Remove "${category.name}" from the category list?`)) return;
    setError('');
    try {
      await client(`/categories/${category.id}`, { method: 'DELETE' });
      await refresh();
    } catch (removeError) {
      setError(removeError.message);
    }
  }

  return (
    <>
      <div className="panel">
        <h2>Material Categories</h2>
        {error && <div className="form-error" role="alert">{error}</div>}
        <div className="category-chips">
          {categories.map((category) => (
            <span className="category-chip" key={category.id}>
              {category.name}
              <button type="button" title={`Remove ${category.name}`} aria-label={`Remove ${category.name}`} onClick={() => removeCategory(category)}>×</button>
            </span>
          ))}
        </div>
        {!categories.length && <p>No categories yet. Add one below.</p>}
      </div>
      <form className="panel module-form" onSubmit={addCategory}>
        <h2>Add Category</h2>
        <div className="form-grid">
          <Input label="Category name" required value={name} onChange={setName} placeholder="e.g. Paint" />
        </div>
        <button className="primary" disabled={saving}><Plus size={16} />{saving ? 'Adding…' : 'Add category'}</button>
      </form>
    </>
  );
}

function Materials({ rows, allMaterials, categories = [], search, setSearch, api: client, refresh, user }) {
  const emptyForm = { code: '', name: '', category: 'Cement', unit: '', min_stock: 0, unit_cost: 0 };
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [actionError, setActionError] = useState('');
  const [selectedMaterialId, setSelectedMaterialId] = useState('');
  const canCreate = ['Admin', 'Storekeeper', 'Procurement'].includes(user.role);
  const categorySuggestions = [...new Set([
    ...categories.map((category) => category.name),
    ...allMaterials.map((material) => material.category),
  ].filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const filteredRows = selectedMaterialId
    ? rows.filter((material) => String(material.id) === selectedMaterialId)
    : rows;
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const visiblePage = Math.min(currentPage, pageCount);
  const visibleRows = filteredRows.slice((visiblePage - 1) * PAGE_SIZE, visiblePage * PAGE_SIZE);

  useEffect(() => setCurrentPage(1), [search, rows.length, selectedMaterialId]);

  function startEdit(material) {
    setEditingId(material.id);
    setForm({
      code: material.code,
      name: material.name,
      category: material.category,
      unit: material.unit,
      min_stock: material.min_stock,
      unit_cost: material.unit_cost,
    });
    setActionError('');
  }

  function cancelEdit() {
    setEditingId(null);
    setForm(emptyForm);
    setActionError('');
  }

  async function saveMaterial() {
    await client(editingId ? `/materials/${editingId}` : '/materials', {
      method: editingId ? 'PATCH' : 'POST',
      body: JSON.stringify(form),
    });
    cancelEdit();
    await refresh();
  }

  async function deleteMaterial(material) {
    if (!window.confirm(`Delete ${material.name}? It will be archived to preserve its transaction history. Materials with remaining stock cannot be deleted.`)) return;
    setActionError('');
    try {
      await client(`/materials/${material.id}`, { method: 'DELETE' });
      if (editingId === material.id) cancelEdit();
      await refresh();
    } catch (error) {
      setActionError(error.message);
    }
  }

  return (
    <>
      <div className="panel">
        <div className="toolbar">
          <div className="search"><Search size={16} /><input placeholder="Search material, code, category…" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
          <label className="field material-filter">Filter material
            <select value={selectedMaterialId} onChange={(event) => setSelectedMaterialId(event.target.value)}>
              <option value="">All materials ({allMaterials.length})</option>
              {allMaterials.map((material) => <option key={material.id} value={material.id}>{material.code} — {material.name} (stock {Number(material.stock).toLocaleString()})</option>)}
            </select>
          </label>
          <span className="list-count">{filteredRows.length} of {rows.length} materials</span>
        </div>
        {actionError && <div className="form-error" role="alert">{actionError}</div>}
        <Table rows={visibleRows} material showTotals paginate={false} onEdit={canCreate ? startEdit : undefined} onDelete={canCreate ? deleteMaterial : undefined} />
        <Pagination total={filteredRows.length} page={visiblePage} pageCount={pageCount} onChange={setCurrentPage} />
      </div>
      {canCreate && <FormCard title={editingId ? 'Edit Material' : 'Add Material'} submitLabel={editingId ? 'Save changes' : 'Create material'} onSubmit={async () => {
        await saveMaterial();
      }} onClear={cancelEdit}>
        <div className="form-grid">
          <Input label="Code" required value={form.code} onChange={(value) => setForm({ ...form, code: value })} />
          <Input label="Material name" required value={form.name} onChange={(value) => setForm({ ...form, name: value })} />
          <ComboInput label="Category" required options={categorySuggestions} placeholder="Type or choose a category" value={form.category} onChange={(value) => setForm({ ...form, category: value })} />
          <Input label="Unit" required value={form.unit} onChange={(value) => setForm({ ...form, unit: value })} />
          <Input label="Minimum stock" type="number" min="0" value={form.min_stock} onChange={(value) => setForm({ ...form, min_stock: value })} />
          <Input label="Unit cost (ETB)" type="number" min="0" value={form.unit_cost} onChange={(value) => setForm({ ...form, unit_cost: value })} />
        </div>
        {editingId && <button type="button" className="cancel-button" onClick={cancelEdit}>Cancel edit</button>}
      </FormCard>}
      {!filteredRows.length && <div className="panel">{allMaterials.length ? (selectedMaterialId ? 'The selected material does not match your search.' : 'No materials match your search.') : 'No materials have been added.'}</div>}
    </>
  );
}

function EquipmentScreen({ api: client, equipment = [], equipmentAssignments = [], equipmentMaintenance = [], equipmentSummary, projects = [], warehouses = [], user, refresh }) {
  const emptyForm = { code: '', name: '', category: 'Power Tools', serial_number: '', warehouse_id: '', purchase_date: '', purchase_cost: 0, notes: '' };
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [action, setAction] = useState(null);
  const [actionForm, setActionForm] = useState({});
  const [actionError, setActionError] = useState('');
  const canManage = ['Admin', 'Storekeeper'].includes(user.role);
  const canAssign = ['Admin', 'Storekeeper', 'Site Engineer'].includes(user.role);
  const showActions = canManage || canAssign;
  const categories = [...new Set([
    'Heavy Equipment', 'Power Tools', 'Hand Tools', 'Survey Equipment',
    'Safety Equipment', 'Vehicles', 'Other',
    ...equipment.map((item) => item.category),
  ].filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const statusLabels = { AVAILABLE: 'Available', ASSIGNED: 'Assigned', MAINTENANCE: 'Maintenance', RETIRED: 'Retired' };
  const rows = equipment.filter((item) => {
    const matchesStatus = !statusFilter || item.status === statusFilter;
    const haystack = `${item.code} ${item.name} ${item.category} ${item.serial_number || ''} ${item.assigned_to || ''} ${item.project_name || ''} ${item.warehouse_name || ''}`.toLowerCase();
    return matchesStatus && haystack.includes(search.toLowerCase());
  });
  const { pageRows, controls } = usePagination(rows);
  const assignmentPage = usePagination(equipmentAssignments);
  const maintenancePage = usePagination(equipmentMaintenance);
  const summary = equipmentSummary || {
    total: equipment.length,
    value: equipment.reduce((sum, item) => sum + Number(item.purchase_cost), 0),
    overdue: equipment.filter((item) => Number(item.overdue)).length,
    available: equipment.filter((item) => item.status === 'AVAILABLE').length,
    assigned: equipment.filter((item) => item.status === 'ASSIGNED').length,
    maintenance: equipment.filter((item) => item.status === 'MAINTENANCE').length,
    byWarehouse: [],
  };

  function startEdit(item) {
    setEditingId(item.id);
    setForm({
      code: item.code,
      name: item.name,
      category: item.category,
      serial_number: item.serial_number || '',
      warehouse_id: item.warehouse_id || '',
      purchase_date: item.purchase_date || '',
      purchase_cost: item.purchase_cost ?? 0,
      notes: item.notes || '',
    });
    setActionError('');
  }

  function cancelEdit() {
    setEditingId(null);
    setForm(emptyForm);
    setActionError('');
  }

  async function saveEquipment() {
    await client(editingId ? `/equipment/${editingId}` : '/equipment', {
      method: editingId ? 'PATCH' : 'POST',
      body: JSON.stringify({ ...form, warehouse_id: form.warehouse_id || null }),
    });
    cancelEdit();
    await refresh();
  }

  async function deleteEquipment(item) {
    if (!window.confirm(`Archive ${item.name}? Its assignment and maintenance history will be kept.`)) return;
    setActionError('');
    try {
      await client(`/equipment/${item.id}`, { method: 'DELETE' });
      if (editingId === item.id) cancelEdit();
      await refresh();
    } catch (error) {
      setActionError(error.message);
    }
  }

  function startAction(type, item) {
    setAction({ type, item });
    setActionError('');
    setActionForm(type === 'assign'
      ? { assigned_to: '', project_id: '', expected_return: '', condition_out: 'Good', notes: '' }
      : type === 'return'
        ? { condition_in: 'Good', notes: '' }
        : { type: 'SERVICE', description: '', vendor: '', cost: 0, started_at: new Date().toISOString().slice(0, 10) });
  }

  async function submitAction() {
    const item = action.item;
    if (action.type === 'assign') {
      await client(`/equipment/${item.id}/assign`, { method: 'POST', body: JSON.stringify(actionForm) });
    } else if (action.type === 'return') {
      await client(`/equipment/${item.id}/return`, { method: 'POST', body: JSON.stringify(actionForm) });
    } else {
      await client(`/equipment/${item.id}/maintenance`, { method: 'POST', body: JSON.stringify(actionForm) });
    }
    setAction(null);
    await refresh();
  }

  async function completeMaintenance(record) {
    if (!window.confirm(`Mark maintenance for ${record.code} — ${record.name} as completed?`)) return;
    setActionError('');
    try {
      await client(`/equipment/maintenance/${record.id}/complete`, { method: 'POST', body: JSON.stringify({}) });
      await refresh();
    } catch (error) {
      setActionError(error.message);
    }
  }

  return (
    <>
      <section className="cards">
        <Card title="Registered Units" value={summary.total} icon={<Wrench />} />
        <Card title="Available" value={summary.available} icon={<Hammer />} />
        <Card title="Assigned Out" value={summary.assigned} icon={<HardHat />} />
        <Card title="In Maintenance" value={summary.maintenance} icon={<Settings />} />
        <Card title="Overdue Returns" value={summary.overdue} danger icon={<CalendarClock />} />
        <Card title="Equipment Value" value={`ETB ${Math.round(summary.value).toLocaleString()}`} icon={<Package />} />
      </section>

      <div className="panel">
        <div className="toolbar">
          <div className="search"><Search size={16} /><input placeholder="Search equipment, code, category, holder…" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
          <Select label="Status" value={statusFilter} onChange={setStatusFilter} emptyLabel="All statuses"
            options={Object.entries(statusLabels).map(([value, label]) => ({ value, label }))} />
          <span className="list-count">{rows.length} of {equipment.length} items</span>
        </div>
        {actionError && <div className="form-error" role="alert">{actionError}</div>}
        <div className="tablewrap"><table>
          <thead><tr><th>Code</th><th>Tool / Equipment</th><th>Category</th><th>Warehouse / Site</th><th>Status</th><th>Assigned To</th><th>Expected Return</th><th>Value (ETB)</th>{showActions && <th>Actions</th>}</tr></thead>
          <tbody>{pageRows.map((item) => {
            const overdue = Number(item.overdue);
            return <tr key={item.id}>
              <td><b>{item.code}</b>{item.serial_number && <small className="cell-note">SN {item.serial_number}</small>}</td>
              <td>{item.name}</td>
              <td>{item.category}</td>
              <td>{item.project_name || item.warehouse_name || '—'}{item.project_name && item.warehouse_name && <small className="cell-note">from {item.warehouse_name}</small>}</td>
              <td><span className={`badge ${overdue ? 'bad' : item.status === 'AVAILABLE' ? 'ok' : 'warn'}`}>{overdue ? 'Overdue' : statusLabels[item.status] || item.status}</span></td>
              <td>{item.assigned_to || '—'}</td>
              <td className={overdue ? 'danger-text' : ''}>{item.expected_return || '—'}{item.open_maintenance ? <small className="cell-note">{item.open_maintenance} open service</small> : ''}</td>
              <td>ETB {Number(item.purchase_cost).toLocaleString()}</td>
              {showActions && <td className="row-actions">
                {canAssign && item.status === 'AVAILABLE' && <button type="button" onClick={() => startAction('assign', item)}>Assign</button>}
                {canAssign && item.status === 'ASSIGNED' && <button type="button" onClick={() => startAction('return', item)}>Return</button>}
                {canManage && item.status === 'AVAILABLE' && <button type="button" onClick={() => startAction('maintenance', item)}>Service</button>}
                {canManage && <button type="button" onClick={() => startEdit(item)}>Edit</button>}
                {canManage && <button type="button" className="delete-button" onClick={() => deleteEquipment(item)}>Archive</button>}
              </td>}
            </tr>;
          })}</tbody>
        </table>
        {!rows.length && <p className="empty-state">{equipment.length ? 'No equipment matches your search or status filter.' : 'No tools or equipment have been registered yet.'}</p>}
        </div>
        {controls}
      </div>

      {action && <FormCard
        title={action.type === 'assign' ? `Assign ${action.item.code} — ${action.item.name}` : action.type === 'return' ? `Return ${action.item.code} — ${action.item.name}` : `Send ${action.item.code} — ${action.item.name} for maintenance`}
        submitLabel={action.type === 'assign' ? 'Assign equipment' : action.type === 'return' ? 'Record return' : 'Open maintenance record'}
        onSubmit={submitAction}
        onClear={() => startAction(action.type, action.item)}
      >
        <div className="action-context">
          <b>{action.item.code} — {action.item.name}</b>
          <span>{action.item.category} · {action.item.warehouse_name || 'No warehouse'} {action.item.status === 'ASSIGNED' ? `· with ${action.item.assigned_to}` : ''}</span>
        </div>
        <div className="form-grid">
          {action.type === 'assign' && <>
            <Input label="Assign to (person or crew)" required value={actionForm.assigned_to} onChange={(value) => setActionForm({ ...actionForm, assigned_to: value })} />
            <Select label="Project / site" value={actionForm.project_id} onChange={(value) => setActionForm({ ...actionForm, project_id: value })} options={projects.map((project) => ({ value: project.id, label: project.name }))} emptyLabel="Select project / site" />
            <Input label="Expected return date" type="date" value={actionForm.expected_return} onChange={(value) => setActionForm({ ...actionForm, expected_return: value })} />
            <Input label="Condition when issued" value={actionForm.condition_out} onChange={(value) => setActionForm({ ...actionForm, condition_out: value })} />
            <Input label="Notes" value={actionForm.notes} onChange={(value) => setActionForm({ ...actionForm, notes: value })} />
          </>}
          {action.type === 'return' && <>
            <Input label="Condition when returned" value={actionForm.condition_in} onChange={(value) => setActionForm({ ...actionForm, condition_in: value })} />
            <Input label="Return notes" value={actionForm.notes} onChange={(value) => setActionForm({ ...actionForm, notes: value })} />
          </>}
          {action.type === 'maintenance' && <>
            <Select label="Maintenance type" value={actionForm.type} onChange={(value) => setActionForm({ ...actionForm, type: value })} options={['SERVICE', 'REPAIR', 'INSPECTION']} />
            <Input label="Description of work" required value={actionForm.description} onChange={(value) => setActionForm({ ...actionForm, description: value })} />
            <Input label="Vendor / workshop" value={actionForm.vendor} onChange={(value) => setActionForm({ ...actionForm, vendor: value })} />
            <Input label="Estimated cost (ETB)" type="number" min="0" value={actionForm.cost} onChange={(value) => setActionForm({ ...actionForm, cost: value })} />
            <Input label="Start date" type="date" value={actionForm.started_at} onChange={(value) => setActionForm({ ...actionForm, started_at: value })} />
          </>}
        </div>
        <button type="button" className="cancel-button" onClick={() => setAction(null)}>Cancel</button>
      </FormCard>}

      {canManage && <FormCard title={editingId ? 'Edit Tool / Equipment' : 'Register Tool / Equipment'} submitLabel={editingId ? 'Save changes' : 'Register equipment'} onSubmit={saveEquipment} onClear={cancelEdit}>
        <div className="form-grid">
          <Input label="Asset code" required value={form.code} onChange={(value) => setForm({ ...form, code: value })} placeholder="e.g. EQ-003" />
          <Input label="Tool / equipment name" required value={form.name} onChange={(value) => setForm({ ...form, name: value })} />
          <ComboInput label="Category" required options={categories} placeholder="Type or choose a category" value={form.category} onChange={(value) => setForm({ ...form, category: value })} />
          <Input label="Serial number" value={form.serial_number} onChange={(value) => setForm({ ...form, serial_number: value })} />
          <Select label="Home warehouse" value={form.warehouse_id} onChange={(value) => setForm({ ...form, warehouse_id: value })} options={warehouses.map((warehouse) => ({ value: warehouse.id, label: warehouse.name }))} emptyLabel="Unassigned / store" />
          <Input label="Purchase date" type="date" value={form.purchase_date} onChange={(value) => setForm({ ...form, purchase_date: value })} />
          <Input label="Purchase cost (ETB)" type="number" min="0" value={form.purchase_cost} onChange={(value) => setForm({ ...form, purchase_cost: value })} />
          <Input label="Notes" value={form.notes} onChange={(value) => setForm({ ...form, notes: value })} />
        </div>
        {editingId && <button type="button" className="cancel-button" onClick={cancelEdit}>Cancel edit</button>}
      </FormCard>}

      <div className="panel">
        <h2>Warehouse Equipment Stock</h2>
        <SimpleTable rows={summary.byWarehouse || []} columns={['warehouse', 'total', 'available', 'assigned', 'maintenance', 'value']}
          labels={['Warehouse', 'Total Units', 'Available', 'Assigned', 'Maintenance', 'Value (ETB)']} />
      </div>

      <div className="panel">
        <h2>Assignment & Return History</h2>
        <div className="tablewrap"><table>
          <thead><tr><th>Equipment</th><th>Assigned To</th><th>Project / Site</th><th>Assigned</th><th>Expected Return</th><th>Returned</th><th>Status</th></tr></thead>
          <tbody>{assignmentPage.pageRows.map((row) => <tr key={row.id}>
            <td><b>{row.code}</b> — {row.name}</td>
            <td>{row.assigned_to}</td>
            <td>{row.project_name || '—'}</td>
            <td>{row.assigned_at}</td>
            <td className={Number(row.overdue) ? 'danger-text' : ''}>{row.expected_return || '—'}</td>
            <td>{row.returned_at || '—'}</td>
            <td><span className={`badge ${row.returned_at ? 'ok' : Number(row.overdue) ? 'bad' : 'warn'}`}>{row.returned_at ? 'Returned' : Number(row.overdue) ? 'Overdue' : 'On site'}</span></td>
          </tr>)}</tbody>
        </table>
        {!equipmentAssignments.length && <p className="empty-state">No equipment assignments yet.</p>}
        </div>
        {assignmentPage.controls}
      </div>

      <div className="panel">
        <h2>Maintenance & Servicing</h2>
        <div className="tablewrap"><table>
          <thead><tr><th>Equipment</th><th>Type</th><th>Work</th><th>Vendor</th><th>Cost (ETB)</th><th>Started</th><th>Completed</th><th>Status</th>{canManage && <th>Action</th>}</tr></thead>
          <tbody>{maintenancePage.pageRows.map((row) => <tr key={row.id}>
            <td><b>{row.code}</b> — {row.name}</td>
            <td>{row.type}</td>
            <td>{row.description}</td>
            <td>{row.vendor || '—'}</td>
            <td>ETB {Number(row.cost).toLocaleString()}</td>
            <td>{row.started_at || '—'}</td>
            <td>{row.completed_at || '—'}</td>
            <td><span className={`badge ${row.status === 'COMPLETED' ? 'ok' : 'warn'}`}>{row.status === 'COMPLETED' ? 'Completed' : 'Open'}</span></td>
            {canManage && <td>{row.status === 'OPEN' && <button type="button" onClick={() => completeMaintenance(row)}><CircleCheckBig size={14} /> Complete</button>}</td>}
          </tr>)}</tbody>
        </table>
        {!equipmentMaintenance.length && <p className="empty-state">No maintenance records yet.</p>}
        </div>
        {maintenancePage.controls}
      </div>
    </>
  );
}

function Table({ rows, material = false, showTotals = false, onEdit, onDelete, paginate = true }) {
  const { pageRows, controls } = usePagination(rows);
  const displayedRows = paginate ? pageRows : rows;
  return <div className="paginated-list"><div className="tablewrap"><table>
    <thead><tr>{material && <th>Code</th>}<th>Material</th><th>Category</th>{showTotals && <><th>Total In</th><th>Total Out</th></>}<th>Stock</th><th>Unit</th><th>Min. Stock</th><th>Unit Cost</th><th>Status</th>{(onEdit || onDelete) && <th>Actions</th>}</tr></thead>
    <tbody>{displayedRows.map((row) => <tr key={row.id}>{material && <td><b>{row.code}</b></td>}<td>{row.name}</td><td>{row.category}</td>{showTotals && <><td className="total-in">{Number(row.total_in ?? 0).toLocaleString()}</td><td className="total-out">{Number(row.total_out ?? 0).toLocaleString()}</td></>}<td><b>{Number(row.stock).toLocaleString()}</b></td><td>{row.unit}</td><td>{row.min_stock}</td><td>ETB {Number(row.unit_cost).toLocaleString()}</td><td><span className={`badge ${row.stock <= row.min_stock ? 'bad' : 'ok'}`}>{row.stock <= row.min_stock ? 'Low Stock' : 'In Stock'}</span></td>{(onEdit || onDelete) && <td className="row-actions">{onEdit && <button type="button" onClick={() => onEdit(row)}>Edit</button>}{onDelete && <button type="button" className="delete-button" onClick={() => onDelete(row)}>Delete</button>}</td>}</tr>)}</tbody>
  </table></div>{paginate && controls}</div>;
}

function Transactions({ rows, type }) {
  const filtered = type ? rows.filter((row) => row.type === type) : rows;
  const { pageRows, controls } = usePagination(filtered);
  return <div className="panel"><h2>{type === 'IN' ? 'Stock Received' : type === 'OUT' ? 'Stock Issued' : 'Transaction History'}</h2><div className="tablewrap"><table>
    <thead><tr><th>Date</th><th>Type</th><th>Code</th><th>Material</th><th>Quantity</th><th>Cost</th><th>Warehouse</th><th>Project / Site</th><th>Reference</th></tr></thead>
    <tbody>{pageRows.map((row) => <tr key={row.id}><td>{row.created_at}</td><td>{row.type}</td><td>{row.code}</td><td>{row.name}</td><td>{Math.abs(row.quantity)} {row.unit}</td><td>ETB {Number(row.unit_cost).toLocaleString()}</td><td>{row.warehouse_name || '—'}</td><td>{row.project_name || '—'}</td><td>{row.reference || '—'}</td></tr>)}</tbody>
  </table></div>{controls}</div>;
}

function FormCard({ title, submitLabel = 'Save', onSubmit, onClear, children }) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      await onSubmit();
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setSaving(false);
    }
  }
  function clear() {
    setError('');
    onClear?.();
  }
  return <form className="panel module-form" onSubmit={submit}><h2>{title}</h2>{children}{error && <div className="form-error" role="alert">{error}</div>}<div className="form-actions"><button className="primary" disabled={saving}><Plus size={16} />{saving ? 'Saving…' : submitLabel}</button>{onClear && <button type="button" className="cancel-button clear-button" disabled={saving} onClick={clear}>Clear</button>}</div></form>;
}

function Input({ label, value, onChange, type = 'text', required = false, min, placeholder, listId, suggestions }) {
  return <label className="field">{label}<input required={required} type={type} min={min} placeholder={placeholder} list={listId} autoComplete="off" value={value ?? ''} onChange={(event) => onChange(event.target.value)} />{listId && suggestions && <datalist id={listId}>{suggestions.map((suggestion) => <option key={suggestion} value={suggestion} />)}</datalist>}</label>;
}

function Select({ label, value, onChange, options, required = false, emptyLabel }) {
  return <label className="field">{label}<select required={required} value={value ?? ''} onChange={(event) => onChange(event.target.value)}>{emptyLabel && <option value="">{emptyLabel}</option>}{options.map((option) => typeof option === 'string' ? <option key={option} value={option}>{option}</option> : <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>;
}

function ComboInput({ label, value, onChange, options, required = false, placeholder }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  useEffect(() => {
    function closeOnOutsideClick(event) {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) setOpen(false);
    }
    document.addEventListener('mousedown', closeOnOutsideClick);
    return () => document.removeEventListener('mousedown', closeOnOutsideClick);
  }, []);
  return (
    <label className="field combo-field" ref={wrapRef}>
      {label}
      <div className="combo-control">
        <input
          required={required}
          autoComplete="off"
          placeholder={placeholder}
          value={value ?? ''}
          onChange={(event) => { onChange(event.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
        />
        <button type="button" className="combo-toggle" aria-label="Show options" aria-expanded={open} onClick={() => setOpen((current) => !current)}>▾</button>
        {open && options.length > 0 && (
          <ul className="combo-options" role="listbox">
            {options.map((option) => (
              <li key={option}>
                <button type="button" role="option" aria-selected={option === value} onMouseDown={(event) => event.preventDefault()} onClick={() => { onChange(option); setOpen(false); }}>
                  {option}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </label>
  );
}

function StockMovement({ type, api: client, allMaterials, warehouses, projects, transactions, refresh }) {
  const [form, setForm] = useState({ material_id: '', quantity: 1, unit_cost: 0, warehouse_id: '', project_id: '', reference: '', notes: '' });
  const isIn = type === 'IN';
  const materials = allMaterials;
  const selected = materials.find((row) => String(row.id) === String(form.material_id));
  const currentStock = selected ? Number(selected.stock) : 0;
  const quantity = Number(form.quantity) || 0;
  const newStock = isIn ? currentStock + quantity : currentStock - quantity;
  const shortage = !isIn && quantity > currentStock;
  return <>
    <FormCard title={isIn ? 'Receive Construction Materials' : 'Issue Materials'} submitLabel={isIn ? 'Record stock in' : 'Record stock out'} onSubmit={async () => {
      await client('/transactions', { method: 'POST', body: JSON.stringify({ ...form, type }) });
      await refresh();
    }} onClear={() => setForm({ material_id: '', quantity: 1, unit_cost: 0, warehouse_id: '', project_id: '', reference: '', notes: '' })}>
      <div className="form-grid">
        <Select label="Material" required value={form.material_id} onChange={(value) => {
          const item = materials.find((row) => String(row.id) === value);
          setForm({ ...form, material_id: value, unit_cost: item?.unit_cost || 0 });
        }} options={materials.map((item) => ({ value: item.id, label: `${item.code} — ${item.name} (stock ${item.stock})` }))} emptyLabel="Select material" />
        <Input label="Quantity" type="number" min="0.01" required value={form.quantity} onChange={(value) => setForm({ ...form, quantity: value })} />
        {isIn && <Input label="Unit cost (ETB)" type="number" min="0" value={form.unit_cost} onChange={(value) => setForm({ ...form, unit_cost: value })} />}
        <Select label="Warehouse" required value={form.warehouse_id} onChange={(value) => setForm({ ...form, warehouse_id: value })} options={warehouses.map((row) => ({ value: row.id, label: row.name }))} emptyLabel="Select warehouse" />
        {!isIn && <Select label="Project / Site" value={form.project_id} onChange={(value) => setForm({ ...form, project_id: value })} options={projects.map((row) => ({ value: row.id, label: row.name }))} emptyLabel="Select project (optional)" />}
        <Input label={isIn ? 'GRN / Reference' : 'Issue reference'} value={form.reference} onChange={(value) => setForm({ ...form, reference: value })} />
      </div>
      {selected && (
        <div className="stock-ledger">
          <div className="stock-ledger-head">
            <b>{selected.code} — {selected.name}</b>
            <span>Unit: {selected.unit}</span>
          </div>
          <div className="stock-ledger-grid">
            <div><span>Total stock in</span><b className="total-in">{Number(selected.total_in ?? 0).toLocaleString()}</b></div>
            <div><span>Total stock out</span><b className="total-out">{Number(selected.total_out ?? 0).toLocaleString()}</b></div>
            <div><span>Current stock</span><b>{currentStock.toLocaleString()}</b></div>
            <div><span>{isIn ? '+' : '−'} This {isIn ? 'stock in' : 'stock out'}</span><b>{quantity.toLocaleString()}</b></div>
            <div><span>New balance</span><b className={newStock < 0 ? 'danger-text' : 'new-balance'}>{newStock.toLocaleString()}</b></div>
          </div>
          <p className="stock-ledger-note">
            {currentStock.toLocaleString()} {isIn ? '+' : '−'} {quantity.toLocaleString()} = {newStock.toLocaleString()} {selected.unit}
          </p>
          {shortage && <p className="stock-warning">Only {currentStock.toLocaleString()} {selected.unit} in stock. Reduce the quantity before issuing.</p>}
        </div>
      )}
    </FormCard>
    <Transactions rows={transactions} type={type} />
  </>;
}

function TransferScreen({ api: client, allMaterials, warehouses, transfers, refresh }) {
  const [form, setForm] = useState({ material_id: '', quantity: 1, source_warehouse_id: '', destination_warehouse_id: '' });
  return <>
    <FormCard title="Transfer Stock Between Warehouses" submitLabel="Complete transfer" onSubmit={async () => {
      await client('/transfers', { method: 'POST', body: JSON.stringify({
        source_warehouse_id: Number(form.source_warehouse_id),
        destination_warehouse_id: Number(form.destination_warehouse_id),
        items: [{ material_id: Number(form.material_id), quantity: Number(form.quantity) }],
      }) });
      await refresh();
    }} onClear={() => setForm({ material_id: '', quantity: 1, source_warehouse_id: '', destination_warehouse_id: '' })}>
      <div className="form-grid">
        <Select label="Material" required value={form.material_id} onChange={(value) => setForm({ ...form, material_id: value })} options={allMaterials.map((item) => ({ value: item.id, label: `${item.code} — ${item.name}` }))} emptyLabel="Select material" />
        <Input label="Quantity" required type="number" min="0.01" value={form.quantity} onChange={(value) => setForm({ ...form, quantity: value })} />
        <Select label="From warehouse" required value={form.source_warehouse_id} onChange={(value) => setForm({ ...form, source_warehouse_id: value })} options={warehouses.map((row) => ({ value: row.id, label: row.name }))} emptyLabel="Select source" />
        <Select label="To warehouse" required value={form.destination_warehouse_id} onChange={(value) => setForm({ ...form, destination_warehouse_id: value })} options={warehouses.map((row) => ({ value: row.id, label: row.name }))} emptyLabel="Select destination" />
      </div>
    </FormCard>
    <div className="panel"><h2>Transfer History</h2><SimpleTable rows={transfers} columns={['reference', 'source_name', 'destination_name', 'items', 'status', 'created_at']} labels={['Reference', 'From', 'To', 'Items', 'Status', 'Date']} /></div>
  </>;
}

function AdjustmentScreen({ api: client, allMaterials, warehouses, transactions, refresh }) {
  const [form, setForm] = useState({ material_id: '', warehouse_id: '', direction: 'IN', quantity: 1, reason: '', reference: '' });
  return <>
    <FormCard title="Stock Adjustment" submitLabel="Record adjustment" onSubmit={async () => {
      await client('/adjustments', { method: 'POST', body: JSON.stringify(form) });
      await refresh();
    }} onClear={() => setForm({ material_id: '', warehouse_id: '', direction: 'IN', quantity: 1, reason: '', reference: '' })}>
      <div className="form-grid">
        <Select label="Material" required value={form.material_id} onChange={(value) => setForm({ ...form, material_id: value })} options={allMaterials.map((item) => ({ value: item.id, label: `${item.code} — ${item.name}` }))} emptyLabel="Select material" />
        <Select label="Warehouse" required value={form.warehouse_id} onChange={(value) => setForm({ ...form, warehouse_id: value })} options={warehouses.map((row) => ({ value: row.id, label: row.name }))} emptyLabel="Select warehouse" />
        <Select label="Adjustment direction" value={form.direction} onChange={(value) => setForm({ ...form, direction: value })} options={['IN', 'OUT']} />
        <Input label="Quantity" type="number" min="0.01" required value={form.quantity} onChange={(value) => setForm({ ...form, quantity: value })} />
        <Input label="Reason" required value={form.reason} onChange={(value) => setForm({ ...form, reason: value })} />
        <Input label="Reference" value={form.reference} onChange={(value) => setForm({ ...form, reference: value })} />
      </div>
    </FormCard>
    <Transactions rows={transactions.filter((row) => row.type === 'ADJUSTMENT')} />
  </>;
}

function ReturnScreen({ api: client, allMaterials, warehouses, projects, transactions, refresh }) {
  const [form, setForm] = useState({ material_id: '', warehouse_id: '', project_id: '', quantity: 1, reason: '', reference: '' });
  return <>
    <FormCard title="Return Material to Stock" submitLabel="Record return" onSubmit={async () => {
      await client('/returns', { method: 'POST', body: JSON.stringify(form) });
      await refresh();
    }} onClear={() => setForm({ material_id: '', warehouse_id: '', project_id: '', quantity: 1, reason: '', reference: '' })}>
      <div className="form-grid">
        <Select label="Material" required value={form.material_id} onChange={(value) => setForm({ ...form, material_id: value })} options={allMaterials.map((item) => ({ value: item.id, label: `${item.code} — ${item.name}` }))} emptyLabel="Select material" />
        <Select label="Return to warehouse" required value={form.warehouse_id} onChange={(value) => setForm({ ...form, warehouse_id: value })} options={warehouses.map((row) => ({ value: row.id, label: row.name }))} emptyLabel="Select warehouse" />
        <Select label="Project / Site" value={form.project_id} onChange={(value) => setForm({ ...form, project_id: value })} options={projects.map((row) => ({ value: row.id, label: row.name }))} emptyLabel="Select project (optional)" />
        <Input label="Quantity" required type="number" min="0.01" value={form.quantity} onChange={(value) => setForm({ ...form, quantity: value })} />
        <Input label="Return reason" required value={form.reason} onChange={(value) => setForm({ ...form, reason: value })} />
        <Input label="Reference" value={form.reference} onChange={(value) => setForm({ ...form, reference: value })} />
      </div>
    </FormCard>
    <Transactions rows={transactions.filter((row) => row.type === 'RETURN')} />
  </>;
}

function EntityScreen({ title, rows, endpoint, fields, allowCreate, allowManage, api: client, refresh }) {
  const empty = { name: '', location: '', status: 'Active' };
  const [form, setForm] = useState(empty);
  const [editing, setEditing] = useState(null);
  const { pageRows, controls } = usePagination(rows);
  const startEdit = (row) => {
    setEditing(row.id);
    setForm({ name: row.name || '', location: row.location || '', status: row.status || 'Active' });
  };
  const cancelEdit = () => { setEditing(null); setForm(empty); };
  return <>
    <div className="panel">
      <h2>{title}</h2>
      {rows.length ? <div className="warehouse">{pageRows.map((row) => (
        <div key={row.id} className="record-row">
          <div>
            <b>{row.name}</b>
            <span>{row.location || 'Location not set'}{row.status ? ` - ${row.status}` : ''}</span>
          </div>
          {allowManage && <div className="actions">
            <button type="button" className="secondary icon-btn" aria-label="Edit" title="Edit" onClick={() => startEdit(row)}><Pencil size={16} /></button>
            <button type="button" className="danger icon-btn" aria-label="Delete" title="Delete" onClick={async () => {
              if (!confirm(`Delete "${row.name}"? This cannot be undone.`)) return;
              await client(`${endpoint}/${row.id}`, { method: 'DELETE' });
              if (editing === row.id) cancelEdit();
              await refresh();
            }}><Trash2 size={16} /></button>
          </div>}
        </div>
      ))}</div> : <p>No records yet.</p>}
      {controls}
    </div>
    {allowCreate && <FormCard title={editing ? `Edit ${title.replace(/s$/, '')}` : `Add ${title.replace(/s$/, '')}`} submitLabel={editing ? 'Update' : 'Save'} onSubmit={async () => {
      if (editing) {
        await client(`${endpoint}/${editing}`, { method: 'PUT', body: JSON.stringify(form) });
        cancelEdit();
      } else {
        await client(endpoint, { method: 'POST', body: JSON.stringify(form) });
        setForm(empty);
      }
      await refresh();
    }} onClear={cancelEdit}>
      <div className="form-grid">
        <Input label="Name" required value={form.name} onChange={(value) => setForm({ ...form, name: value })} />
        <Input label="Location" value={form.location} onChange={(value) => setForm({ ...form, location: value })} />
        {fields.includes('status') && <Select label="Status" value={form.status} onChange={(value) => setForm({ ...form, status: value })} options={['Active', 'On Hold', 'Completed']} />}
      </div>
      {editing && <p className="empty-note">Editing an existing record. Click Clear to cancel.</p>}
    </FormCard>}
  </>;
}
function Suppliers({ api: client, suppliers, refresh, user }) {
  const [form, setForm] = useState({ name: '', phone: '', email: '' });
  const canCreate = ['Admin', 'Procurement'].includes(user.role);
  return <>
    <div className="panel"><h2>Suppliers</h2><SimpleTable rows={suppliers} columns={['name', 'phone', 'email']} labels={['Supplier', 'Phone', 'Email']} /></div>
    {canCreate && <FormCard title="Add Supplier" submitLabel="Save supplier" onSubmit={async () => {
      await client('/suppliers', { method: 'POST', body: JSON.stringify(form) });
      setForm({ name: '', phone: '', email: '' });
      await refresh();
    }} onClear={() => setForm({ name: '', phone: '', email: '' })}><div className="form-grid">
      <Input label="Supplier name" required value={form.name} onChange={(value) => setForm({ ...form, name: value })} />
      <Input label="Phone" value={form.phone} onChange={(value) => setForm({ ...form, phone: value })} />
      <Input label="Email" type="email" value={form.email} onChange={(value) => setForm({ ...form, email: value })} />
    </div></FormCard>}
  </>;
}

function PurchaseOrders({ api: client, allMaterials, suppliers, purchaseOrders, refresh, user }) {
  const [form, setForm] = useState({ supplier_id: '', material_id: '', quantity: 1, unit_cost: 0, expected_at: '', po_box: '', notes: '' });
  const canCreate = ['Admin', 'Procurement'].includes(user.role);
  const { pageRows, controls } = usePagination(purchaseOrders);
  const savedPoBoxes = [...new Set(purchaseOrders.map((order) => order.po_box).filter(Boolean))];
  return <>
    <div className="panel"><h2>Purchase Orders</h2>{pageRows.map((order) => <div className="record-row" key={order.id}>
      <div><b>{order.number}</b><small>{order.supplier_name} · Expected {order.expected_at || 'not set'}</small>{order.po_box && <small>PO Box: {order.po_box}</small>}<small>{order.items.map((item) => `${item.code}: ${item.received_quantity}/${item.quantity} ${item.unit}`).join(' · ')}</small></div>
      <span className={`badge ${order.status === 'CLOSED' ? 'ok' : 'bad'}`}>{order.status}</span>
    </div>)}{controls}</div>
    {canCreate && <FormCard title="Create Purchase Order" submitLabel="Create PO" onSubmit={async () => {
      await client('/purchase-orders', { method: 'POST', body: JSON.stringify({
        supplier_id: Number(form.supplier_id), expected_at: form.expected_at || null, po_box: form.po_box, notes: form.notes,
        items: [{ material_id: Number(form.material_id), quantity: Number(form.quantity), unit_cost: Number(form.unit_cost) }],
      }) });
      await refresh();
    }} onClear={() => setForm({ supplier_id: '', material_id: '', quantity: 1, unit_cost: 0, expected_at: '', po_box: '', notes: '' })}><div className="form-grid">
      <Select label="Supplier" required value={form.supplier_id} onChange={(value) => setForm({ ...form, supplier_id: value })} options={suppliers.map((row) => ({ value: row.id, label: row.name }))} emptyLabel="Select supplier" />
      <Select label="Material" required value={form.material_id} onChange={(value) => {
        const selected = allMaterials.find((item) => String(item.id) === value);
        setForm({ ...form, material_id: value, unit_cost: selected?.unit_cost || 0 });
      }} options={allMaterials.map((row) => ({ value: row.id, label: `${row.code} — ${row.name}` }))} emptyLabel="Select material" />
      <Input label="Quantity" required type="number" min="0.01" value={form.quantity} onChange={(value) => setForm({ ...form, quantity: value })} />
      <Input label="Unit cost" required type="number" min="0" value={form.unit_cost} onChange={(value) => setForm({ ...form, unit_cost: value })} />
      <Input label="Expected date" type="date" value={form.expected_at} onChange={(value) => setForm({ ...form, expected_at: value })} />
      <ComboInput label="PO Box" value={form.po_box} onChange={(value) => setForm({ ...form, po_box: value })} options={savedPoBoxes} placeholder="Choose a saved PO Box or type a new one" />
      <Input label="Notes" value={form.notes} onChange={(value) => setForm({ ...form, notes: value })} />
    </div></FormCard>}
  </>;
}

function GRNs({ api: client, purchaseOrders, warehouses, grns, refresh, user }) {
  const [form, setForm] = useState({ purchase_order_id: '', warehouse_id: '', reference: '' });
  const order = purchaseOrders.find((row) => String(row.id) === form.purchase_order_id);
  const [quantities, setQuantities] = useState({});
  const canReceive = ['Admin', 'Storekeeper'].includes(user.role);
  return <>
    <div className="panel"><h2>Goods Received Notes</h2><SimpleTable rows={grns} columns={['number', 'purchase_order_number', 'supplier_name', 'warehouse_name', 'reference', 'created_at']} labels={['GRN', 'PO', 'Supplier', 'Warehouse', 'Reference', 'Received']} /></div>
    {canReceive && <FormCard title="Receive Against Purchase Order" submitLabel="Create GRN and receive stock" onSubmit={async () => {
      const items = (order?.items || []).map((item) => ({ order_item_id: item.id, quantity: Number(quantities[item.id] || 0) })).filter((item) => item.quantity > 0);
      await client(`/purchase-orders/${form.purchase_order_id}/receive`, { method: 'POST', body: JSON.stringify({ warehouse_id: Number(form.warehouse_id), items, reference: form.reference }) });
      await refresh();
    }} onClear={() => { setForm({ purchase_order_id: '', warehouse_id: '', reference: '' }); setQuantities({}); }}><div className="form-grid">
      <Select label="Purchase order" required value={form.purchase_order_id} onChange={(value) => { setForm({ ...form, purchase_order_id: value }); setQuantities({}); }} options={purchaseOrders.filter((row) => row.status !== 'CLOSED').map((row) => ({ value: row.id, label: `${row.number} · ${row.supplier_name} · ${row.status}` }))} emptyLabel="Select open PO" />
      <Select label="Receive into warehouse" required value={form.warehouse_id} onChange={(value) => setForm({ ...form, warehouse_id: value })} options={warehouses.map((row) => ({ value: row.id, label: row.name }))} emptyLabel="Select warehouse" />
      <Input label="GRN / delivery reference" value={form.reference} onChange={(value) => setForm({ ...form, reference: value })} />
    </div>
      {order?.items.map((item) => <Input key={item.id} label={`${item.code} ${item.name}: outstanding ${item.quantity - item.received_quantity} ${item.unit}`} type="number" min="0" value={quantities[item.id] || ''} onChange={(value) => setQuantities({ ...quantities, [item.id]: value })} />)}
    </FormCard>}
  </>;
}

function MaterialRequests({ api: client, allMaterials, projects, warehouses, requests, refresh, user }) {
  const emptyForm = { project_id: '', material_id: '', quantity: 1, notes: '' };
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [issueWarehouse, setIssueWarehouse] = useState('');
  const canRequest = ['Admin', 'Site Engineer'].includes(user.role);
  const canApprove = ['Admin', 'Manager'].includes(user.role);
  const canIssue = ['Admin', 'Storekeeper'].includes(user.role);
  const { pageRows, controls } = usePagination(requests);

  function startEdit(request) {
    if (request.items.length !== 1) {
      window.alert('This request has multiple materials. Only single-material requests can be edited here.');
      return;
    }
    setEditingId(request.id);
    setForm({
      project_id: String(request.project_id),
      material_id: String(request.items[0].material_id),
      quantity: request.items[0].quantity,
      notes: request.notes || '',
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function resetForm() {
    setEditingId(null);
    setForm(emptyForm);
  }

  async function saveRequest() {
    await client(editingId ? `/requests/${editingId}` : '/requests', {
      method: editingId ? 'PATCH' : 'POST',
      body: JSON.stringify({ project_id: Number(form.project_id), notes: form.notes, items: [{ material_id: Number(form.material_id), quantity: Number(form.quantity) }] }),
    });
    resetForm();
    await refresh();
  }

  async function remove(request) {
    if (!window.confirm(`Delete request ${request.number}? This cannot be undone.`)) return;
    try {
      await client(`/requests/${request.id}`, { method: 'DELETE' });
      if (editingId === request.id) resetForm();
      await refresh();
    } catch (error) { window.alert(error.message); }
  }

  return <>
    <div className="panel"><h2>Material Requests</h2>
      {pageRows.map((request) => {
        const canModify = canRequest && (user.role === 'Admin' || request.requested_by === user.id);
        return <div className="record-row" key={request.id}>
          <div><b>{request.number}</b><small>{request.project_name} · Requested by {request.requested_by_name} · {request.items.map((item) => `${item.code} ${item.quantity} ${item.unit}`).join(', ')}</small><small>{request.notes}</small></div>
          <div className="record-actions"><span className={`badge ${request.status === 'ISSUED' ? 'ok' : 'bad'}`}>{request.status}</span>
            {canApprove && request.status === 'PENDING' && <><button onClick={() => act(`/requests/${request.id}/approve`)}>Approve</button><button onClick={() => act(`/requests/${request.id}/reject`)}>Reject</button></>}
            {canIssue && request.status === 'APPROVED' && <><select aria-label="Issue from warehouse" value={issueWarehouse} onChange={(event) => setIssueWarehouse(event.target.value)}><option value="">Warehouse</option>{warehouses.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select><button disabled={!issueWarehouse} onClick={() => issue(request.id)}>Issue</button></>}
            {canModify && request.status === 'PENDING' && <button onClick={() => startEdit(request)}>Edit</button>}
            {canModify && ['PENDING', 'REJECTED'].includes(request.status) && <button className="delete-button" onClick={() => remove(request)}>Delete</button>}
          </div>
        </div>;
      })}
      {!requests.length && <p>No material requests yet.</p>}
      {controls}
    </div>
    {canRequest && <FormCard title={editingId ? 'Edit Material Request' : 'Create Material Request'} submitLabel={editingId ? 'Save changes' : 'Submit request'} onSubmit={saveRequest} onClear={resetForm}><div className="form-grid">
      <Select label="Project / Site" required value={form.project_id} onChange={(value) => setForm({ ...form, project_id: value })} options={projects.map((row) => ({ value: row.id, label: row.name }))} emptyLabel="Select project" />
      <Select label="Material" required value={form.material_id} onChange={(value) => setForm({ ...form, material_id: value })} options={allMaterials.map((row) => ({ value: row.id, label: `${row.code} — ${row.name}` }))} emptyLabel="Select material" />
      <Input label="Quantity" required min="0.01" type="number" value={form.quantity} onChange={(value) => setForm({ ...form, quantity: value })} />
      <Input label="Notes" value={form.notes} onChange={(value) => setForm({ ...form, notes: value })} />
    </div></FormCard>}
  </>;

  async function act(path) {
    try { await client(path, { method: 'POST' }); await refresh(); } catch (error) { window.alert(error.message); }
  }
  async function issue(id) {
    try { await client(`/requests/${id}/issue`, { method: 'POST', body: JSON.stringify({ warehouse_id: Number(issueWarehouse) }) }); await refresh(); } catch (error) { window.alert(error.message); }
  }
}

function DailyConsumption({ api: client }) {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => { client('/reports/consumption').then(setRows).catch((loadError) => setError(loadError.message)); }, []);
  return <div className="panel"><h2>Daily Material Consumption</h2>{error && <div className="form-error">{error}</div>}<SimpleTable rows={rows} columns={['day', 'code', 'name', 'project_name', 'consumed', 'unit']} labels={['Date', 'Code', 'Material', 'Project / Site', 'Consumed', 'Unit']} /></div>;
}

function Reports({ api: client, usage }) {
  const [period, setPeriod] = useState('monthly');
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => { client(`/reports/period?period=${period}`).then(setRows).catch((loadError) => setError(loadError.message)); }, [period]);
  return <>
    <div className="panel"><div className="toolbar"><h2>Stock Activity Reports</h2><Select label="Report period" value={period} onChange={setPeriod} options={['daily', 'weekly', 'monthly', 'yearly']} /></div>
      {error && <div className="form-error">{error}</div>}
      <SimpleTable rows={rows} columns={['period', 'received', 'issued', 'returned', 'adjusted', 'issued_value', 'transaction_count']} labels={['Period', 'Received', 'Issued', 'Returned', 'Adjustment', 'Issued value (ETB)', 'Transactions']} />
    </div>
    <div className="panel"><h2>Material Usage Summary</h2><UsageTable rows={usage} /></div>
  </>;
}

function StockValuation({ data }) {
  const value = data.materials.reduce((sum, item) => sum + item.stock * item.unit_cost, 0);
  return <div className="panel"><h2>Current Stock Valuation</h2><p className="valuation-total">ETB {value.toLocaleString()}</p><Table rows={data.materials} material /></div>;
}

function LowStock({ rows }) {
  return <div className="panel"><h2>Low-stock Alerts</h2><Table rows={rows} material /></div>;
}

function UsageTable({ rows }) {
  const { pageRows, controls } = usePagination(rows);
  return <div className="paginated-list"><div className="tablewrap"><table><thead><tr><th>Code</th><th>Material</th><th>Category</th><th>Received</th><th>Used</th><th>Usage Value</th></tr></thead><tbody>
    {pageRows.map((row) => <tr key={row.id}><td>{row.code}</td><td>{row.name}</td><td>{row.category}</td><td>{row.received} {row.unit}</td><td>{row.used} {row.unit}</td><td>ETB {Number(row.usage_value).toLocaleString()}</td></tr>)}
  </tbody></table></div>{controls}</div>;
}

function UserManagement({ api: client, users, refresh }) {
  const [form, setForm] = useState({ username: '', password: '', role: 'Storekeeper' });
  const { pageRows, controls } = usePagination(users);
  return <>
    <div className="panel"><h2>Users and Roles</h2>{pageRows.map((item) => <div className="record-row" key={item.id}>
      <div><b>{item.username}</b><small>Created {item.created_at}</small></div><span>{item.role}</span>
      <span className={`badge ${item.active ? 'ok' : 'bad'}`}>{item.active ? 'Active' : 'Disabled'}</span>
      <select aria-label={`Role for ${item.username}`} value={item.role} onChange={(event) => update(item.id, { role: event.target.value })}>{roles.map((role) => <option key={role}>{role}</option>)}</select>
      <button onClick={() => update(item.id, { active: !item.active })}>{item.active ? 'Disable' : 'Enable'}</button>
    </div>)}{controls}</div>
    <FormCard title="Create User" submitLabel="Create user" onSubmit={async () => {
      await client('/users', { method: 'POST', body: JSON.stringify(form) });
      setForm({ username: '', password: '', role: 'Storekeeper' });
      await refresh();
    }} onClear={() => setForm({ username: '', password: '', role: 'Storekeeper' })}><div className="form-grid">
      <Input label="Username" required value={form.username} onChange={(value) => setForm({ ...form, username: value })} />
      <Input label="Temporary password (3+ characters)" required type="password" value={form.password} onChange={(value) => setForm({ ...form, password: value })} />
      <Select label="Role" value={form.role} onChange={(value) => setForm({ ...form, role: value })} options={roles} />
    </div></FormCard>
  </>;

  async function update(id, changes) {
    try { await client(`/users/${id}`, { method: 'PATCH', body: JSON.stringify(changes) }); await refresh(); } catch (error) { window.alert(error.message); }
  }
}

function AuditLog({ rows }) {
  return <div className="panel"><h2>Audit Log</h2><SimpleTable rows={rows} columns={['created_at', 'username', 'role', 'action', 'entity_type', 'entity_id', 'details']} labels={['Date', 'User', 'Role', 'Action', 'Entity', 'ID', 'Details']} /></div>;
}

function SimpleTable({ rows, columns, labels }) {
  const { pageRows, controls } = usePagination(rows);
  return <div className="paginated-list"><div className="tablewrap"><table><thead><tr>{labels.map((label) => <th key={label}>{label}</th>)}</tr></thead><tbody>
    {pageRows.map((row, index) => <tr key={row.id ?? `${row.period || row.day || row.number || ''}-${index}`}>{columns.map((column) => <td key={column}>{row[column] ?? '—'}</td>)}</tr>)}
  </tbody></table>{rows.length === 0 && <p className="empty-state">No records to display.</p>}</div>{controls}</div>;
}

createRoot(document.getElementById('root')).render(<App />);
