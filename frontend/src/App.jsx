
import React, { useEffect, useState } from 'react';
import {
  DndContext, PointerSensor, KeyboardSensor, closestCorners,
  useSensor, useSensors, useDraggable, useDroppable
} from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Routes, Route, Navigate, useNavigate, useParams, Link
} from 'react-router-dom';
import {
  Bug, LayoutDashboard, FolderKanban, Plus, Search, LogOut,
  Users, MessageSquare, Paperclip, ArrowUpRight, CheckCircle2,
  Clock3, X, Menu, Bell, CheckCheck, Activity, GripVertical,
  SlidersHorizontal, BarChart3
} from 'lucide-react';
import api from './api';

function Auth({ mode = 'login', onAuth }) {
  const nav = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');

    try {
      const response = await api.post(
        `/api/auth/${mode}`,
        mode === 'register' ? { name, email, password } : { email, password }
      );
      const token = response.data.access_token;
      const loggedInUser = response.data.user;

      if (!token || !loggedInUser) {
        throw new Error('The server did not return a valid login session.');
      }

      sessionStorage.setItem('bug_token', token);
      sessionStorage.setItem('bug_user', JSON.stringify(loggedInUser));
      onAuth(loggedInUser);
      nav('/', { replace: true });
    } catch (err) {
      setError(err.response?.data?.detail || err.message || 'Authentication failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="auth-brand">
        <div className="brand-mark"><Bug /></div>
        <span>IssueFlow</span>
      </div>

      <form className="auth-card" onSubmit={submit}>
        <span className="eyebrow">WORKSPACE ACCESS</span>
        <h1>{mode === 'login' ? 'Welcome back' : 'Create your account'}</h1>
        <p className="muted">Track issues. Ship better software.</p>

        {mode === 'register' && (
          <label>
            Full name
            <input
              required
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="Your name"
            />
          </label>
        )}

        <label>
          Email address
          <input
            type="email"
            required
            value={email}
            onChange={e => setEmail(e.target.value)}
            placeholder="you@example.com"
          />
        </label>

        <label>
          Password
          <input
            type="password"
            minLength="8"
            required
            value={password}
            onChange={e => setPassword(e.target.value)}
            placeholder="At least 8 characters"
          />
        </label>

        {error && <div className="error">{error}</div>}

        <button className="primary full" disabled={busy}>
          {busy
            ? 'Please wait…'
            : mode === 'login'
              ? 'Sign in'
              : 'Create account'}
        </button>

        <p className="auth-switch">
          {mode === 'login'
            ? "Don't have an account?"
            : 'Already registered?'}{' '}
          <Link to={mode === 'login' ? '/register' : '/login'}>
            {mode === 'login' ? 'Create one' : 'Sign in'}
          </Link>
        </p>
      </form>

      <p className="auth-foot">
        A calmer way to manage the work that matters.
      </p>
    </div>
  );
}

function App() {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const nav = useNavigate();

  function logout() {
    sessionStorage.removeItem('bug_token');
    sessionStorage.removeItem('bug_user');
    setUser(null);
    nav('/login', { replace: true });
  }

  useEffect(() => {
    const token = sessionStorage.getItem('bug_token');
    if (!token) {
      sessionStorage.removeItem('bug_user');
      setAuthLoading(false);
      return;
    }

    api.get('/api/auth/me')
      .then(response => {
        sessionStorage.setItem('bug_user', JSON.stringify(response.data));
        setUser(response.data);
      })
      .catch(() => {
        sessionStorage.removeItem('bug_token');
        sessionStorage.removeItem('bug_user');
        setUser(null);
      })
      .finally(() => setAuthLoading(false));
  }, []);

  if (authLoading) {
    return <div className="auth-loading">Checking your IssueFlow session…</div>;
  }

  return (
    <Routes>
      <Route
        path="/login"
        element={user ? <Navigate to="/" replace /> : <Auth mode="login" onAuth={setUser} />}
      />
      <Route
        path="/register"
        element={user ? <Navigate to="/" replace /> : <Auth mode="register" onAuth={setUser} />}
      />
      <Route
        path="/*"
        element={user ? <Shell user={user} logout={logout} /> : <Navigate to="/login" replace />}
      />
    </Routes>
  );
}

function Shell({ user, logout }) {
  const [projects, setProjects] = useState([]);
  const [active, setActive] = useState(null);
  const [menu, setMenu] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const nav = useNavigate();
  const unreadCount = notifications.filter(item => !item.is_read).length;

  async function load() {
    try {
      const response = await api.get('/api/projects');
      setProjects(response.data);
      if (!active && response.data.length) setActive(response.data[0]);
    } catch (error) {
      console.error('Could not load projects:', error);
    }
  }

  async function loadNotifications() {
    try {
      const response = await api.get('/api/notifications', { params: { limit: 30 } });
      setNotifications(response.data);
    } catch (error) {
      console.error('Could not load notifications:', error);
    }
  }

  async function openNotification(item) {
    try {
      if (!item.is_read) await api.patch(`/api/notifications/${item.id}/read`);
      await loadNotifications();
      setShowNotifications(false);
      nav(`/projects/${item.project_id}`);
    } catch (error) {
      console.error('Could not open notification:', error);
    }
  }

  async function markAllRead() {
    try {
      await api.post('/api/notifications/read-all');
      await loadNotifications();
    } catch (error) {
      console.error('Could not mark notifications as read:', error);
    }
  }

  useEffect(() => {
    load();
    loadNotifications();
    const timer = window.setInterval(loadNotifications, 30000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="app-shell">
      <aside className={`sidebar ${menu ? 'open' : ''}`}>
        <div className="side-brand">
          <div className="brand-mark"><Bug /></div>
          <span>IssueFlow</span>
          <button className="icon-btn mobile-only" onClick={() => setMenu(false)}><X /></button>
        </div>
        <div className="workspace-label">WORKSPACE</div>
        <button className="nav-item active" onClick={() => nav('/')}>
          <LayoutDashboard size={17} /> Overview
        </button>
        <div className="side-section">
          <span>YOUR PROJECTS</span>
          <button className="tiny-add" onClick={() => nav('/projects/new')}><Plus size={16} /></button>
        </div>
        {projects.map(project => (
          <button
            key={project.id}
            className={`project-nav ${active?.id === project.id ? 'selected' : ''}`}
            onClick={() => {
              setActive(project);
              nav(`/projects/${project.id}`);
              setMenu(false);
            }}
          >
            <span className="project-dot">{project.key.slice(0, 1)}</span>
            <span>{project.name}</span>
          </button>
        ))}
        <button className="nav-item muted-nav" onClick={() => nav('/projects/new')}>
          <Plus size={16} /> Add project
        </button>
        <div className="side-bottom">
          <div className="avatar">{user.name?.[0]?.toUpperCase()}</div>
          <div className="user-meta"><b>{user.name}</b><small>{user.email}</small></div>
          <button className="icon-btn" onClick={logout} title="Sign out"><LogOut size={17} /></button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <button className="icon-btn mobile-only" onClick={() => setMenu(true)}><Menu /></button>
          <div className="crumb">Workspace <span>/</span> <b>Projects</b></div>
          <div className="topbar-actions">
            <div className="notification-area">
              <button
                className={`icon-btn notification-trigger ${showNotifications ? 'is-open' : ''}`}
                onClick={() => setShowNotifications(value => !value)}
                aria-label="Notifications"
              >
                <Bell size={18} />
                {unreadCount > 0 && <span className="notification-count">{unreadCount > 9 ? '9+' : unreadCount}</span>}
              </button>
              {showNotifications && (
                <div className="notification-popover">
                  <div className="notification-head">
                    <div><b>Notifications</b><small>{unreadCount} unread</small></div>
                    <button className="text-action" onClick={markAllRead} disabled={!unreadCount}><CheckCheck size={14} /> Mark all read</button>
                  </div>
                  <div className="notification-list">
                    {notifications.length ? notifications.map(item => (
                      <button
                        key={item.id}
                        className={`notification-item ${item.is_read ? '' : 'unread'}`}
                        onClick={() => openNotification(item)}
                      >
                        <span className="notification-dot" />
                        <span className="notification-copy">
                          <b>{item.message}</b>
                          <small>{item.project_name} · {new Date(item.created_at).toLocaleString()}</small>
                        </span>
                      </button>
                    )) : <div className="notification-empty">You're all caught up.</div>}
                  </div>
                </div>
              )}
            </div>
            <div className="top-right"><span className="online-dot"></span> All systems operational</div>
          </div>
        </header>

        <Routes>
          <Route path="/" element={<Dashboard projects={projects} user={user} />} />
          <Route
            path="/projects/new"
            element={<ProjectCreate onCreated={project => { load(); nav(`/projects/${project.id}`); }} />}
          />
          <Route path="/projects/:id" element={<ProjectPage />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </main>
    </div>
  );
}

function Dashboard({ projects, user }) {
  const [issues, setIssues] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/api/analytics/overview')
      .then(response => setAnalytics(response.data))
      .catch(error => console.error('Could not load analytics:', error));

    (async () => {
      let all = [];

      for (const p of projects) {
        try {
          const r = await api.get(`/api/projects/${p.id}/issues`);

          all = all.concat(
            r.data.map(i => ({
              ...i,
              project_name: p.name,
              project_key: p.key
            }))
          );
        } catch (e) {
          console.error(e);
        }
      }

      setIssues(all);
      setLoading(false);
    })();
  }, [projects]);

  const done = issues.filter(x => x.status === 'done').length;

  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">YOUR WORKSPACE</span>
          <h1>Good to see you, {user.name.split(' ')[0]}.</h1>
          <p className="muted">
            Here’s what’s happening across your projects.
          </p>
        </div>

        <button
          className="primary"
          onClick={() => window.location.assign('/projects/new')}
        >
          <Plus size={17} /> New project
        </button>
      </div>

      <div className="stats-grid">
        <Stat
          icon={<FolderKanban />}
          label="Projects"
          value={projects.length}
          tone="violet"
        />
        <Stat
          icon={<Bug />}
          label="Total issues"
          value={issues.length}
          tone="blue"
        />
        <Stat
          icon={<Clock3 />}
          label="In progress"
          value={issues.filter(x => x.status === 'in_progress').length}
          tone="amber"
        />
        <Stat
          icon={<CheckCircle2 />}
          label="Completed"
          value={done}
          tone="green"
        />
      </div>

      <div className="analytics-grid">
        <section className="panel analytics-panel">
          <div className="analytics-title"><div><BarChart3 size={17} /><h2>Issues by status</h2></div><span>{analytics?.total_issues ?? issues.length} total</span></div>
          {Object.entries(analytics?.status_counts || { todo: 0, in_progress: 0, in_review: 0, done: 0 }).map(([key, value]) => {
            const total = analytics?.total_issues || issues.length || 1;
            return <div className="metric-row" key={key}>
              <div className="metric-label"><span>{key.replace('_', ' ')}</span><b>{value}</b></div>
              <div className="bar-track"><div className={`bar-fill status-${key}`} style={{ width: `${Math.max(0, value / total * 100)}%` }} /></div>
            </div>;
          })}
        </section>
        <section className="panel analytics-panel">
          <div className="analytics-title"><div><SlidersHorizontal size={17} /><h2>Priority distribution</h2></div><span>Across your projects</span></div>
          {Object.entries(analytics?.priority_counts || { critical: 0, high: 0, medium: 0, low: 0 }).map(([key, value]) => {
            const total = analytics?.total_issues || issues.length || 1;
            return <div className="metric-row" key={key}>
              <div className="metric-label"><span>{key}</span><b>{value}</b></div>
              <div className="bar-track"><div className={`bar-fill priority-${key}`} style={{ width: `${Math.max(0, value / total * 100)}%` }} /></div>
            </div>;
          })}
        </section>
      </div>

      <section className="panel project-progress-panel">
        <div className="analytics-title"><div><FolderKanban size={17} /><h2>Project progress</h2></div><span>{analytics?.project_summaries?.length || 0} projects</span></div>
        {analytics?.project_summaries?.length ? analytics.project_summaries.map(project => (
          <div className="project-progress-row" key={project.id}>
            <div className="project-progress-meta"><div><b>{project.name}</b><small>{project.key} · {project.completed_issues} of {project.total_issues} issues completed</small></div><strong>{project.completion_rate}%</strong></div>
            <div className="bar-track"><div className="bar-fill project-progress-fill" style={{ width: `${project.completion_rate}%` }} /></div>
          </div>
        )) : <p className="muted">Create or join a project to see its progress here.</p>}
      </section>

      <div className="section-heading">
        <div>
          <h2>Recent issues</h2>
          <p className="muted">Latest activity from your projects</p>
        </div>
      </div>

      <div className="panel">
        <IssueTable issues={issues.slice(0, 8)} loading={loading} />
      </div>

      <div className="section-heading">
        <div>
          <h2>Your projects</h2>
          <p className="muted">Jump back into your team's work</p>
        </div>
      </div>

      <div className="project-grid">
        {projects.map(p => (
          <Link
            className="project-card"
            to={`/projects/${p.id}`}
            key={p.id}
          >
            <div className="project-card-top">
              <span className="project-icon">{p.key[0]}</span>
              <span className="pill">{p.key}</span>
            </div>

            <h3>{p.name}</h3>
            <p>{p.description || 'No description added yet.'}</p>

            <div className="project-card-foot">
              Open project <ArrowUpRight size={15} />
            </div>
          </Link>
        ))}

        {!projects.length && (
          <div className="empty-card">
            <FolderKanban />
            <h3>No projects yet</h3>
            <p>Create a project to start tracking work with your team.</p>
            <Link className="primary" to="/projects/new">
              <Plus size={16} /> Create project
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ icon, label, value, tone }) {
  return (
    <div className="stat-card">
      <div className={`stat-icon ${tone}`}>{icon}</div>
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
    </div>
  );
}

function ProjectCreate({ onCreated }) {
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();

    try {
      const r = await api.post('/api/projects', {
        name,
        key,
        description
      });

      onCreated(r.data);
    } catch (e) {
      setError(e.response?.data?.detail || 'Could not create project');
    }
  }

  return (
    <div className="page narrow">
      <span className="eyebrow">NEW WORKSPACE</span>
      <h1>Create a project</h1>
      <p className="muted">
        Give your team a place to organize issues and ship work.
      </p>

      <form className="panel form-panel" onSubmit={submit}>
        <label>
          Project name
          <input
            required
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder="e.g. Website Redesign"
          />
        </label>

        <label>
          Project key
          <input
            required
            maxLength="12"
            value={key}
            onChange={e =>
              setKey(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
            }
            placeholder="e.g. WEB"
          />
          <small>Short identifier used in issue references.</small>
        </label>

        <label>
          Description
          <textarea
            rows="4"
            value={description}
            onChange={e => setDescription(e.target.value)}
            placeholder="What is this project about?"
          />
        </label>

        {error && <div className="error">{error}</div>}

        <div className="form-actions">
          <Link className="secondary" to="/">Cancel</Link>
          <button className="primary">Create project</button>
        </div>
      </form>
    </div>
  );
}

function ProjectPage() {
  const { id } = useParams();
  const [project, setProject] = useState(null);
  const [members, setMembers] = useState([]);
  const [issues, setIssues] = useState([]);
  const [showNew, setShowNew] = useState(false);
  const [detail, setDetail] = useState(null);
  const [showMembers, setShowMembers] = useState(false);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState({
    q: '', status: '', priority: '', issue_type: '', assignee_id: '',
    created_after: '', created_before: '', sort_by: 'updated_at', sort_order: 'desc'
  });
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [loadingIssues, setLoadingIssues] = useState(false);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  async function load(nextFilters = filters) {
    try {
      setLoadingIssues(true);
      const params = Object.fromEntries(
        Object.entries(nextFilters).filter(([, value]) => value !== '' && value != null)
      );
      const [projectResponse, membersResponse, issuesResponse] = await Promise.all([
        api.get(`/api/projects/${id}`),
        api.get(`/api/projects/${id}/members`),
        api.get(`/api/projects/${id}/issues`, { params })
      ]);
      setProject(projectResponse.data);
      setMembers(membersResponse.data);
      setIssues(issuesResponse.data);
      setError('');
    } catch (err) {
      setError(err.response?.data?.detail || 'Unable to load project');
    } finally {
      setLoadingIssues(false);
    }
  }

  useEffect(() => {
    setProject(null);
    setMembers([]);
    setIssues([]);
    setFilters({ q: '', status: '', priority: '', issue_type: '', assignee_id: '', created_after: '', created_before: '', sort_by: 'updated_at', sort_order: 'desc' });
    load({ q: '', status: '', priority: '', issue_type: '', assignee_id: '', created_after: '', created_before: '', sort_by: 'updated_at', sort_order: 'desc' });
  }, [id]);

  const role = project?.role;
  const isViewer = role === 'viewer';
  const isAdmin = role === 'admin';
  const columns = [
    ['todo', 'To do'],
    ['in_progress', 'In progress'],
    ['in_review', 'In review'],
    ['done', 'Done']
  ];

  function updateFilter(field, value) {
    setFilters(current => ({ ...current, [field]: value }));
  }

  async function handleDragEnd(event) {
    const { active, over } = event;
    if (!over || isViewer) return;
    const issue = issues.find(item => item.id === Number(active.id));
    const nextStatus = String(over.id);
    if (!issue || !columns.some(([status]) => status === nextStatus) || issue.status === nextStatus) return;

    setIssues(current => current.map(item => item.id === issue.id ? { ...item, status: nextStatus } : item));
    try {
      await api.patch(`/api/issues/${issue.id}`, { status: nextStatus });
      await load();
    } catch (err) {
      alert(err.response?.data?.detail || 'Could not move issue');
      await load();
    }
  }

  if (error) return <div className="page"><div className="error">{error}</div></div>;
  if (!project) return <div className="page muted">Loading project…</div>;

  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">{project.key} / PROJECT</span>
          <h1>{project.name}</h1>
          <p className="muted">{project.description || 'Project issue board and team workspace.'}</p>
          <span className="pill">Your role: {role}</span>
        </div>
        <div className="heading-actions">
          <button className="secondary" onClick={() => setShowMembers(true)}><Users size={16} /> Team <span className="count">{members.length}</span></button>
          {!isViewer && <button className="primary" onClick={() => setShowNew(true)}><Plus size={17} /> Create issue</button>}
        </div>
      </div>

      <section className="panel filter-panel">
        <div className="filter-panel-head">
          <div><SlidersHorizontal size={16} /><b>Search & filters</b><span>{issues.length} matching issues</span></div>
          <button className="text-action" onClick={() => setFiltersOpen(value => !value)}>{filtersOpen ? 'Hide filters' : 'Show filters'}</button>
        </div>
        {filtersOpen && <>
          <div className="issue-filter-grid">
            <label className="filter-search">Search<input value={filters.q} onChange={e => updateFilter('q', e.target.value)} onKeyDown={e => e.key === 'Enter' && load()} placeholder="Search title or description…" /></label>
            <label>Status<select value={filters.status} onChange={e => updateFilter('status', e.target.value)}><option value="">All statuses</option><option value="todo">To do</option><option value="in_progress">In progress</option><option value="in_review">In review</option><option value="done">Done</option></select></label>
            <label>Priority<select value={filters.priority} onChange={e => updateFilter('priority', e.target.value)}><option value="">All priorities</option><option value="critical">Critical</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></label>
            <label>Type<select value={filters.issue_type} onChange={e => updateFilter('issue_type', e.target.value)}><option value="">All types</option><option value="bug">Bug</option><option value="task">Task</option><option value="feature">Feature</option></select></label>
            <label>Assignee<select value={filters.assignee_id} onChange={e => updateFilter('assignee_id', e.target.value)}><option value="">Anyone</option><option value="0">Unassigned</option>{members.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
            <label>Created from<input type="date" value={filters.created_after} onChange={e => updateFilter('created_after', e.target.value)} /></label>
            <label>Created to<input type="date" value={filters.created_before} onChange={e => updateFilter('created_before', e.target.value)} /></label>
            <label>Sort by<select value={filters.sort_by} onChange={e => updateFilter('sort_by', e.target.value)}><option value="updated_at">Last updated</option><option value="created_at">Date created</option><option value="priority">Priority</option><option value="title">Title</option></select></label>
            <label>Order<select value={filters.sort_order} onChange={e => updateFilter('sort_order', e.target.value)}><option value="desc">Newest / descending</option><option value="asc">Oldest / ascending</option></select></label>
          </div>
          <div className="filter-actions">
            <button className="secondary" onClick={() => { const clean = { q: '', status: '', priority: '', issue_type: '', assignee_id: '', created_after: '', created_before: '', sort_by: 'updated_at', sort_order: 'desc' }; setFilters(clean); load(clean); }}>Clear filters</button>
            <button className="primary" onClick={() => load()}><Search size={15} /> Apply filters</button>
          </div>
        </>}
      </section>

      <div className="kanban-heading"><div><h2>Kanban board</h2><p className="muted">Drag an issue card to another column to update its status.</p></div>{loadingIssues && <span className="muted">Refreshing…</span>}</div>
      <DndContext sensors={sensors} collisionDetection={closestCorners} onDragEnd={handleDragEnd}>
        <div className="board">
          {columns.map(([status, label]) => (
            <DroppableColumn key={status} status={status} label={label} count={issues.filter(issue => issue.status === status).length}>
              {issues.filter(issue => issue.status === status).map(issue => (
                <IssueCard
                  key={issue.id}
                  issue={issue}
                  project={project}
                  onClick={() => setDetail(issue)}
                  onMove={async (item, nextStatus) => {
                    try { await api.patch(`/api/issues/${item.id}`, { status: nextStatus }); await load(); }
                    catch (err) { alert(err.response?.data?.detail || 'Could not update issue'); }
                  }}
                  canEdit={!isViewer}
                />
              ))}
            </DroppableColumn>
          ))}
        </div>
      </DndContext>

      {showNew && <IssueModal project={project} members={members} onClose={() => setShowNew(false)} onSaved={() => { setShowNew(false); load(); }} />}
      {detail && <IssueDetail issue={issues.find(item => item.id === detail.id) || detail} members={members} role={role} onClose={() => setDetail(null)} onSaved={() => { setDetail(null); load(); }} />}
      {showMembers && <MembersModal project={project} members={members} isAdmin={isAdmin} onClose={() => setShowMembers(false)} onSaved={() => load()} />}
    </div>
  );
}

function DroppableColumn({ status, label, count, children }) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <section ref={setNodeRef} className={`board-column ${isOver ? 'drop-target' : ''}`}>
      <div className="column-heading">
        <span className={`status-dot ${status}`} />
        <b>{label}</b>
        <span className="count">{count}</span>
      </div>
      <div className="column-content">
        {children}
        {!count && <div className="column-empty">Drop an issue here</div>}
      </div>
    </section>
  );
}

function IssueCard({ issue, project, onClick, onMove, canEdit }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: issue.id,
    disabled: !canEdit,
  });
  const style = {
    transform: CSS.Translate.toString(transform),
    opacity: isDragging ? 0.45 : 1,
  };

  return (
    <div ref={setNodeRef} style={style} className="issue-card" onClick={onClick}>
      <div className="issue-card-top">
        <span className={`type-tag ${issue.issue_type}`}>{issue.issue_type}</span>
        <span className={`priority ${issue.priority}`}>{issue.priority}</span>
        {canEdit && <button className="drag-handle" title="Drag to change status" onClick={e => e.stopPropagation()} {...attributes} {...listeners}><GripVertical size={15} /></button>}
      </div>
      <h4>{issue.title}</h4>
      <div className="issue-card-foot">
        <span className="issue-key">{project.key}-{issue.id}</span>
        <span className="assignee-mini">{issue.assignee_name?.[0] || '—'}</span>
      </div>
      {canEdit && (
        <select className="move-select" value={issue.status} onClick={e => e.stopPropagation()} onChange={e => onMove(issue, e.target.value)}>
          <option value="todo">To do</option><option value="in_progress">In progress</option><option value="in_review">In review</option><option value="done">Done</option>
        </select>
      )}
    </div>
  );
}

function IssueModal({ project, members, onClose, onSaved }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [type, setType] = useState('bug');
  const [priority, setPriority] = useState('medium');
  const [assignee, setAssignee] = useState('');
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();

    try {
      await api.post(`/api/projects/${project.id}/issues`, {
        title,
        description,
        issue_type: type,
        priority,
        assignee_id: assignee ? Number(assignee) : null
      });

      onSaved();
    } catch (e) {
      setError(e.response?.data?.detail || 'Could not create issue');
    }
  }

  return (
    <Modal title="Create an issue" onClose={onClose}>
      <form onSubmit={submit} className="modal-form">
        <label>
          Issue title
          <input
            required
            minLength="3"
            value={title}
            onChange={e => setTitle(e.target.value)}
            placeholder="What needs to be fixed or built?"
          />
        </label>

        <label>
          Description
          <textarea
            rows="4"
            value={description}
            onChange={e => setDescription(e.target.value)}
            placeholder="Add details, steps to reproduce, expected behaviour…"
          />
        </label>

        <div className="two-fields">
          <label>
            Type
            <select value={type} onChange={e => setType(e.target.value)}>
              <option value="bug">Bug</option>
              <option value="task">Task</option>
              <option value="feature">Feature</option>
            </select>
          </label>

          <label>
            Priority
            <select
              value={priority}
              onChange={e => setPriority(e.target.value)}
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
          </label>
        </div>

        <label>
          Assignee
          <select
            value={assignee}
            onChange={e => setAssignee(e.target.value)}
          >
            <option value="">Unassigned</option>
            {members.map(m => (
              <option value={m.id} key={m.id}>{m.name}</option>
            ))}
          </select>
        </label>

        {error && <div className="error">{error}</div>}

        <button className="primary full">Create issue</button>
      </form>
    </Modal>
  );
}

function IssueDetail({ issue, members, role, onClose, onSaved }) {
  const [comments, setComments] = useState([]);
  const [body, setBody] = useState('');
  const [attachments, setAttachments] = useState([]);
  const [activity, setActivity] = useState([]);
  const [error, setError] = useState('');

  const isViewer = role === 'viewer';
  const isAdmin = role === 'admin';

  async function load() {
    try {
      const [c, a, history] = await Promise.all([
        api.get(`/api/issues/${issue.id}/comments`),
        api.get(`/api/issues/${issue.id}/attachments`),
        api.get(`/api/issues/${issue.id}/activity`)
      ]);

      setComments(c.data);
      setAttachments(a.data);
      setActivity(history.data);
    } catch (e) {
      setError(e.response?.data?.detail || 'Could not load issue activity');
    }
  }

  useEffect(() => {
    load();
  }, [issue.id]);

  async function comment(e) {
    e.preventDefault();

    try {
      await api.post(`/api/issues/${issue.id}/comments`, { body });
      setBody('');
      load();
    } catch (e) {
      setError(e.response?.data?.detail || 'Could not add comment');
    }
  }

  async function upload(e) {
    const f = e.target.files[0];
    if (!f) return;

    const fd = new FormData();
    fd.append('file', f);

    try {
      await api.post(`/api/issues/${issue.id}/attachments`, fd);
      load();
      e.target.value = '';
    } catch (e) {
      setError(e.response?.data?.detail || 'Upload failed');
    }
  }

  async function patch(data) {
    try {
      await api.patch(`/api/issues/${issue.id}`, data);
      onSaved();
    } catch (e) {
      setError(e.response?.data?.detail || 'Update failed');
    }
  }

  async function removeIssue() {
    if (!window.confirm('Delete this issue?')) return;

    try {
      await api.delete(`/api/issues/${issue.id}`);
      onSaved();
    } catch (e) {
      setError(e.response?.data?.detail || 'Delete failed');
    }
  }

  return (
    <Modal title={`Issue #${issue.id}`} onClose={onClose} wide>
      <div className="detail-layout">
        <div className="detail-main">
          <span className={`type-tag ${issue.issue_type}`}>
            {issue.issue_type}
          </span>

          <h2>{issue.title}</h2>

          <p className="detail-description">
            {issue.description || 'No description provided.'}
          </p>

          <div className="detail-section">
            <h3><Activity size={17} /> Activity history</h3>
            {activity.length ? <div className="activity-timeline">
              {activity.map(item => <div className="activity-item" key={item.id}>
                <span className="activity-marker" />
                <div><b>{item.actor_name}</b><span>{item.summary}</span><small>{new Date(item.created_at).toLocaleString()}</small></div>
              </div>)}
            </div> : <p className="muted">No activity has been recorded yet.</p>}
          </div>

          <div className="detail-section">
            <h3><MessageSquare size={17} /> Comments</h3>

            {comments.map(c => (
              <div className="comment" key={c.id}>
                <div className="avatar small">{c.author[0]}</div>
                <div>
                  <b>{c.author}</b>
                  <small>{new Date(c.created_at).toLocaleString()}</small>
                  <p>{c.body}</p>
                </div>
              </div>
            ))}

            {!isViewer && (
              <form className="comment-form" onSubmit={comment}>
                <textarea
                  rows="2"
                  value={body}
                  onChange={e => setBody(e.target.value)}
                  placeholder="Write a comment…"
                  required
                />
                <button className="primary" disabled={!body.trim()}>
                  Send
                </button>
              </form>
            )}

            {isViewer && (
              <p className="muted">Viewers cannot add comments.</p>
            )}
          </div>

          <div className="detail-section">
            <h3><Paperclip size={17} /> Attachments</h3>

            {attachments.map(a => (
              <a
                className="attachment"
                key={a.id}
                href={`${import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000'}${a.url}`}
                target="_blank"
                rel="noreferrer"
              >
                {a.filename}
              </a>
            ))}

            {!isViewer && (
              <label className="upload-label">
                + Upload screenshot / file
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  onChange={upload}
                />
              </label>
            )}
          </div>

          {error && <div className="error">{error}</div>}
        </div>

        <aside className="detail-side">
          <label>
            Status
            {isViewer ? (
              <div className="status-pill">{issue.status.replace('_', ' ')}</div>
            ) : (
              <select
                value={issue.status}
                onChange={e => patch({ status: e.target.value })}
              >
                <option value="todo">To do</option>
                <option value="in_progress">In progress</option>
                <option value="in_review">In review</option>
                <option value="done">Done</option>
              </select>
            )}
          </label>

          <label>
            Priority
            {isViewer ? (
              <div className={`priority ${issue.priority}`}>
                {issue.priority}
              </div>
            ) : (
              <select
                value={issue.priority}
                onChange={e => patch({ priority: e.target.value })}
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            )}
          </label>

          <label>
            Assignee
            {isViewer ? (
              <div>{issue.assignee_name || 'Unassigned'}</div>
            ) : (
              <select
                value={issue.assignee_id || ''}
                onChange={e =>
                  patch({
                    assignee_id: e.target.value
                      ? Number(e.target.value)
                      : null
                  })
                }
              >
                <option value="">Unassigned</option>
                {members.map(m => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
            )}
          </label>

          <div className="meta-line">
            <span>Reported by</span>
            <b>{issue.reporter_name}</b>
          </div>

          <div className="meta-line">
            <span>Created</span>
            <b>{new Date(issue.created_at).toLocaleDateString()}</b>
          </div>

          {isAdmin && (
            <button className="danger-btn" onClick={removeIssue}>
              Delete issue
            </button>
          )}
        </aside>
      </div>
    </Modal>
  );
}

function MembersModal({
  project, members, isAdmin, onClose, onSaved
}) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('developer');
  const [error, setError] = useState('');

  async function add(e) {
    e.preventDefault();

    try {
      await api.post(`/api/projects/${project.id}/members`, {
        email,
        role
      });

      setEmail('');
      setError('');
      onSaved();
    } catch (e) {
      setError(e.response?.data?.detail || 'Could not add member');
    }
  }

  return (
    <Modal title="Project team" onClose={onClose}>
      <div className="member-list">
        {members.map(m => (
          <div className="member-row" key={m.id}>
            <div className="avatar">{m.name[0]}</div>
            <div>
              <b>{m.name}</b>
              <small>{m.email}</small>
            </div>
            <span className="pill">{m.role}</span>
          </div>
        ))}
      </div>

      {isAdmin ? (
        <form className="add-member" onSubmit={add}>
          <h3>Add a teammate</h3>

          <label>
            Email address
            <input
              type="email"
              required
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="teammate@example.com"
            />
          </label>

          <label>
            Role
            <select
              value={role}
              onChange={e => setRole(e.target.value)}
            >
              <option value="developer">Developer</option>
              <option value="viewer">Viewer</option>
              <option value="admin">Admin</option>
            </select>
          </label>

          {error && <div className="error">{error}</div>}

          <button className="primary full">Add member</button>
        </form>
      ) : (
        <p className="muted">Only project admins can add team members.</p>
      )}
    </Modal>
  );
}

function Modal({ title, onClose, children, wide }) {
  return (
    <div
      className="modal-backdrop"
      onMouseDown={e => e.target === e.currentTarget && onClose()}
    >
      <div className={`modal ${wide ? 'wide' : ''}`}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose}>
            <X />
          </button>
        </div>

        {children}
      </div>
    </div>
  );
}

function IssueTable({ issues, loading }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Issue</th>
            <th>Type</th>
            <th>Priority</th>
            <th>Status</th>
            <th>Assignee</th>
          </tr>
        </thead>

        <tbody>
          {loading ? (
            <tr>
              <td colSpan="5" className="muted">Loading issues…</td>
            </tr>
          ) : (
            issues.map(i => (
              <tr key={i.id}>
                <td>
                  <b>{i.title}</b>
                  <small>{i.project_key}-{i.id} · {i.project_name}</small>
                </td>
                <td>
                  <span className={`type-tag ${i.issue_type}`}>
                    {i.issue_type}
                  </span>
                </td>
                <td>
                  <span className={`priority ${i.priority}`}>
                    {i.priority}
                  </span>
                </td>
                <td>
                  <span className={`status-pill ${i.status}`}>
                    {i.status.replace('_', ' ')}
                  </span>
                </td>
                <td>{i.assignee_name || 'Unassigned'}</td>
              </tr>
            ))
          )}

          {!loading && !issues.length && (
            <tr>
              <td colSpan="5" className="empty-row">
                No issues yet. Create your first project issue.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export default App;
