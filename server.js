const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const DB_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DB_DIR, 'db.json');

const seedData = {
  projects: [
    { id: 1, name: 'Personal OS', color: '#7c3aed' },
    { id: 2, name: 'Work Sprint', color: '#2563eb' },
  ],
  tasks: [
    {
      id: 1,
      title: 'Plan weekly deep-work blocks',
      notes: 'Reserve 3 sessions for strategy and writing.',
      projectId: 2,
      priority: 'high',
      dueDate: new Date().toISOString().slice(0, 10),
      estimateMin: 90,
      status: 'todo',
      createdAt: new Date().toISOString(),
    },
    {
      id: 2,
      title: 'Journal and capture reflection notes',
      notes: 'What worked this week? What drained energy?',
      projectId: 1,
      priority: 'medium',
      dueDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      estimateMin: 30,
      status: 'todo',
      createdAt: new Date().toISOString(),
    },
  ],
  sessions: [],
  counters: {
    project: 3,
    task: 3,
    session: 1,
  },
};

function ensureDb() {
  if (!fs.existsSync(DB_DIR)) {
    fs.mkdirSync(DB_DIR, { recursive: true });
  }

  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify(seedData, null, 2));
  }
}

function readDb() {
  ensureDb();
  return JSON.parse(fs.readFileSync(DB_FILE, 'utf-8'));
}

function writeDb(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString();
      if (body.length > 1_000_000) {
        reject(new Error('Payload too large'));
      }
    });

    req.on('end', () => {
      if (!body) {
        resolve({});
        return;
      }

      try {
        resolve(JSON.parse(body));
      } catch (err) {
        reject(new Error('Invalid JSON'));
      }
    });
  });
}

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const map = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
  };

  return map[ext] || 'application/octet-stream';
}

function serveStatic(req, res) {
  const reqPath = req.url === '/' ? '/index.html' : req.url;
  const safePath = path.normalize(reqPath).replace(/^\.\.(\/|\\|$)/, '');
  const filePath = path.join(PUBLIC_DIR, safePath);

  if (!filePath.startsWith(PUBLIC_DIR)) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }

    res.writeHead(200, { 'Content-Type': getMimeType(filePath) });
    res.end(data);
  });
}

function enrichTasks(db) {
  return db.tasks.map((task) => {
    const project = db.projects.find((p) => p.id === task.projectId);
    return { ...task, projectName: project?.name || 'Inbox', projectColor: project?.color || '#4b5563' };
  });
}

function computeInsights(db) {
  const nowDate = new Date().toISOString().slice(0, 10);
  const tasks = enrichTasks(db);
  const todo = tasks.filter((t) => t.status !== 'done');
  const done = tasks.filter((t) => t.status === 'done');
  const overdue = todo.filter((t) => t.dueDate < nowDate).length;
  const focusMinutesToday = db.sessions
    .filter((s) => s.date === nowDate)
    .reduce((acc, session) => acc + session.durationMin, 0);

  return {
    metrics: {
      tasksOpen: todo.length,
      tasksDone: done.length,
      overdue,
      focusMinutesToday,
    },
    todayAgenda: todo
      .sort((a, b) => {
        const dateCmp = a.dueDate.localeCompare(b.dueDate);
        if (dateCmp !== 0) return dateCmp;
        const prioRank = { high: 0, medium: 1, low: 2 };
        return prioRank[a.priority] - prioRank[b.priority];
      })
      .slice(0, 5),
  };
}

async function handleApi(req, res) {
  const db = readDb();
  const { method, url } = req;

  if (method === 'GET' && url === '/api/bootstrap') {
    sendJson(res, 200, {
      projects: db.projects,
      tasks: enrichTasks(db),
      sessions: db.sessions,
      insights: computeInsights(db),
    });
    return;
  }

  if (method === 'POST' && url === '/api/projects') {
    const payload = await parseBody(req);
    if (!payload.name) {
      sendJson(res, 400, { error: 'Project name is required' });
      return;
    }

    const project = {
      id: db.counters.project++,
      name: payload.name.trim(),
      color: payload.color || '#334155',
    };

    db.projects.push(project);
    writeDb(db);
    sendJson(res, 201, project);
    return;
  }

  if (method === 'POST' && url === '/api/tasks') {
    const payload = await parseBody(req);
    if (!payload.title) {
      sendJson(res, 400, { error: 'Task title is required' });
      return;
    }

    const task = {
      id: db.counters.task++,
      title: payload.title.trim(),
      notes: payload.notes?.trim() || '',
      projectId: Number(payload.projectId) || db.projects[0]?.id,
      priority: payload.priority || 'medium',
      dueDate: payload.dueDate || new Date().toISOString().slice(0, 10),
      estimateMin: Number(payload.estimateMin) || 25,
      status: payload.status === 'done' ? 'done' : 'todo',
      createdAt: new Date().toISOString(),
    };

    db.tasks.unshift(task);
    writeDb(db);
    sendJson(res, 201, { ...task, projectName: db.projects.find((p) => p.id === task.projectId)?.name });
    return;
  }

  if (method === 'PATCH' && url.startsWith('/api/tasks/')) {
    const id = Number(url.split('/').pop());
    const payload = await parseBody(req);
    const task = db.tasks.find((item) => item.id === id);
    if (!task) {
      sendJson(res, 404, { error: 'Task not found' });
      return;
    }

    Object.assign(task, {
      title: payload.title?.trim() ?? task.title,
      notes: payload.notes?.trim() ?? task.notes,
      projectId: payload.projectId ? Number(payload.projectId) : task.projectId,
      priority: payload.priority || task.priority,
      dueDate: payload.dueDate || task.dueDate,
      estimateMin: payload.estimateMin ? Number(payload.estimateMin) : task.estimateMin,
      status: payload.status || task.status,
    });

    writeDb(db);
    sendJson(res, 200, task);
    return;
  }

  if (method === 'POST' && url === '/api/sessions') {
    const payload = await parseBody(req);
    const session = {
      id: db.counters.session++,
      taskId: Number(payload.taskId) || null,
      durationMin: Math.max(5, Number(payload.durationMin) || 25),
      date: payload.date || new Date().toISOString().slice(0, 10),
      mood: payload.mood || 'steady',
      note: payload.note?.trim() || '',
    };

    db.sessions.unshift(session);
    writeDb(db);
    sendJson(res, 201, session);
    return;
  }

  if (method === 'GET' && url === '/api/insights') {
    sendJson(res, 200, computeInsights(db));
    return;
  }

  sendJson(res, 404, { error: 'API route not found' });
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.url.startsWith('/api/')) {
      await handleApi(req, res);
      return;
    }

    serveStatic(req, res);
  } catch (error) {
    sendJson(res, 500, { error: error.message || 'Server error' });
  }
});

server.listen(PORT, () => {
  ensureDb();
  console.log(`Timeboard running at http://localhost:${PORT}`);
});
