const state = {
  projects: [],
  tasks: [],
  sessions: [],
  insights: null,
};

const metricsEl = document.querySelector('#metrics');
const agendaListEl = document.querySelector('#agenda-list');
const taskListEl = document.querySelector('#task-list');
const projectSelectEl = document.querySelector('#project-select');
const sessionTaskEl = document.querySelector('#session-task');
const taskCardTemplate = document.querySelector('#task-card-template');

const formatDate = (dateString) => new Date(dateString).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

async function request(path, options = {}) {
  const response = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });

  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(payload.error || 'Request failed');
  }

  return response.json();
}

function renderMetrics() {
  const metrics = state.insights?.metrics;
  if (!metrics) return;

  const cards = [
    ['Open Tasks', metrics.tasksOpen],
    ['Completed', metrics.tasksDone],
    ['Overdue', metrics.overdue],
    ['Focus Minutes Today', metrics.focusMinutesToday],
  ];

  metricsEl.innerHTML = cards
    .map(([label, value]) => `<div class="metric"><span>${label}</span><b>${value}</b></div>`)
    .join('');
}

function renderAgenda() {
  const agenda = state.insights?.todayAgenda || [];
  agendaListEl.innerHTML = agenda
    .map(
      (task) => `
      <li class="agenda-item">
        <strong>${task.title}</strong><br/>
        <small>${task.projectName} · ${formatDate(task.dueDate)} · ${task.priority}</small>
      </li>
    `,
    )
    .join('');
}

function renderTaskOptions() {
  projectSelectEl.innerHTML = state.projects
    .map((project) => `<option value="${project.id}">${project.name}</option>`)
    .join('');

  const todoTasks = state.tasks.filter((task) => task.status !== 'done');
  sessionTaskEl.innerHTML = `<option value="">General deep work</option>${todoTasks
    .map((task) => `<option value="${task.id}">${task.title}</option>`)
    .join('')}`;
}

function renderTasks() {
  taskListEl.innerHTML = '';

  state.tasks.forEach((task) => {
    const fragment = taskCardTemplate.content.cloneNode(true);
    const card = fragment.querySelector('.task-card');
    const statusButton = fragment.querySelector('.toggle-status');

    fragment.querySelector('h3').textContent = task.title;
    fragment.querySelector('.notes').textContent = task.notes || 'No additional context';
    fragment.querySelector('.due').textContent = `Due ${formatDate(task.dueDate)}`;
    fragment.querySelector('.estimate').textContent = `${task.estimateMin} min`;

    const projectPill = fragment.querySelector('.project-pill');
    projectPill.textContent = task.projectName || 'Inbox';
    projectPill.style.backgroundColor = task.projectColor || '#475569';

    statusButton.textContent = task.status === 'done' ? 'Reopen' : 'Done';
    statusButton.addEventListener('click', async () => {
      await request(`/api/tasks/${task.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: task.status === 'done' ? 'todo' : 'done' }),
      });
      await loadDashboard();
    });

    if (task.status === 'done') {
      card.classList.add('done');
    }

    taskListEl.appendChild(fragment);
  });
}

async function loadDashboard() {
  const payload = await request('/api/bootstrap');
  state.projects = payload.projects;
  state.tasks = payload.tasks;
  state.sessions = payload.sessions;
  state.insights = payload.insights;

  renderMetrics();
  renderAgenda();
  renderTasks();
  renderTaskOptions();
}

document.querySelector('#task-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const formData = new FormData(event.target);
  const payload = Object.fromEntries(formData.entries());

  await request('/api/tasks', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

  event.target.reset();
  await loadDashboard();
});

document.querySelector('#session-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const formData = new FormData(event.target);
  const payload = Object.fromEntries(formData.entries());

  await request('/api/sessions', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

  event.target.reset();
  await loadDashboard();
});

loadDashboard().catch((error) => {
  console.error(error);
  alert(`Could not load app: ${error.message}`);
});
