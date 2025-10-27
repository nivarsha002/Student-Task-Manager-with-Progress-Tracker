/* Advanced offline Student Task Manager
   - LocalStorage persistence
   - FullCalendar month view (drag & drop updates task date)
   - Search (debounced), filter, sort
   - Priorities, tags, subtasks
   - Import/Export JSON
   - PDF report (jsPDF)
*/

const STORAGE_KEY = 'stm_adv_offline_v1';
let tasks = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
let editingId = null;
let calendar = null;

// DOM refs
const els = {
  form: document.getElementById('taskForm'),
  title: document.getElementById('taskTitle'),
  desc: document.getElementById('taskDesc'),
  deadline: document.getElementById('taskDeadline'),
  priority: document.getElementById('taskPriority'),
  tags: document.getElementById('taskTags'),
  subtasks: document.getElementById('taskSubtasks'),
  saveBtn: document.getElementById('saveBtn'),
  clearBtn: document.getElementById('clearBtn'),
  taskList: document.getElementById('taskList'),
  progressBar: document.getElementById('progressBar'),
  progressText: document.getElementById('progressText'),
  filterStatus: document.getElementById('filterStatus'),
  sortBy: document.getElementById('sortBy'),
  search: document.getElementById('search'),
  exportBtn: document.getElementById('exportBtn'),
  importBtn: document.getElementById('importBtn'),
  importFile: document.getElementById('importFile'),
  reportBtn: document.getElementById('reportBtn'),
  completeAllDue: document.getElementById('completeAllDue'),
  clearCompleted: document.getElementById('clearCompleted'),
  themeToggle: document.getElementById('themeToggle'),
  infiniteLoader: document.getElementById('infiniteLoader')
};

// helper
function uid(){ return Date.now().toString(36) + Math.random().toString(36).slice(2,6); }
function save(){ localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks)); }

// schedule render with rAF to avoid layout thrash
let renderScheduled = false;
function scheduleRender(){ if(renderScheduled) return; renderScheduled=true; requestAnimationFrame(()=>{ renderAll(); renderScheduled=false; }); }

// CRUD
function addOrUpdateTask(e){
  e && e.preventDefault();
  const t = els.title.value.trim();
  const dl = els.deadline.value;
  if(!t || !dl) return alert('Please add title and deadline');
  const item = {
    title: t,
    desc: els.desc.value.trim(),
    deadline: dl,
    status: 'pending',
    priority: els.priority.value,
    tags: (els.tags.value||'').split(',').map(s=>s.trim()).filter(Boolean),
    subtasks: (els.subtasks.value||'').split('|').map(s=>s.trim()).filter(Boolean).map(text=>({text, done:false})),
    updated: new Date().toISOString()
  };
  if(editingId){
    const idx = tasks.findIndex(x=>x.id===editingId);
    if(idx>-1){ item.id = editingId; item.created = tasks[idx].created; tasks[idx] = item; editingId=null; els.saveBtn.textContent='Save Task'; }
  } else {
    item.id = uid();
    item.created = new Date().toISOString();
    tasks.unshift(item);
  }
  save(); els.form.reset(); scheduleRender(); refreshCalendar();
}

function editTask(id){
  const t = tasks.find(x=>x.id===id); if(!t) return;
  editingId = id;
  els.title.value = t.title;
  els.desc.value = t.desc;
  els.deadline.value = t.deadline;
  els.priority.value = t.priority || 'medium';
  els.tags.value = (t.tags||[]).join(', ');
  els.subtasks.value = (t.subtasks||[]).map(s=>s.text).join('|');
  els.saveBtn.textContent = 'Update Task';
  window.scrollTo({top:0, behavior:'smooth'});
}

function deleteTask(id){
  if(!confirm('Delete this task?')) return;
  tasks = tasks.filter(x=>x.id!==id);
  save(); scheduleRender(); refreshCalendar();
}

function toggleStatus(id){
  const t = tasks.find(x=>x.id===id); if(!t) return;
  t.status = t.status === 'pending' ? 'inprogress' : t.status === 'inprogress' ? 'completed' : 'pending';
  save(); scheduleRender(); refreshCalendar();
}

function markSubtask(id, idx){
  const t = tasks.find(x=>x.id===id); if(!t || !t.subtasks) return;
  t.subtasks[idx].done = !t.subtasks[idx].done;
  save(); scheduleRender();
}

// filter/sort/search pipeline
function getFilteredSorted(){
  const s = (els.search.value || '').trim().toLowerCase();
  const f = els.filterStatus.value;
  const sort = els.sortBy.value;
  let list = [...tasks];
  if(s) list = list.filter(t=> (t.title + ' ' + t.desc + ' ' + (t.tags||[]).join(' ')).toLowerCase().includes(s));
  if(f !== 'all') list = list.filter(t => t.status === f);
  if(sort === 'deadlineAsc') list.sort((a,b)=>a.deadline.localeCompare(b.deadline));
  else if(sort === 'deadlineDesc') list.sort((a,b)=>b.deadline.localeCompare(a.deadline));
  else if(sort === 'titleAsc') list.sort((a,b)=>a.title.localeCompare(b.title));
  else if(sort === 'priorityDesc') list.sort((a,b)=>priorityRank(b.priority)-priorityRank(a.priority));
  return list;
}
function priorityRank(p){ return p==='high'?3: p==='medium'?2:1; }

// rendering
let renderedCount = 0; const PAGE_SIZE = 30;
function renderTasks(){
  const list = getFilteredSorted();
  const container = els.taskList;
  if(renderedCount === 0) container.innerHTML = '';
  const start = renderedCount;
  const end = Math.min(list.length, start + PAGE_SIZE);
  for(let i=start;i<end;i++){
    const t = list[i];
    const card = document.createElement('div');
    card.className = 'taskItem ' + (t.priority ? 'priority-'+t.priority : '');
    const left = document.createElement('div'); left.className='taskLeft';
    const title = document.createElement('div'); title.className='taskTitle'; title.textContent = t.title;
    const meta = document.createElement('div'); meta.className='taskMeta'; meta.textContent = `${new Date(t.deadline).toLocaleDateString()} • ${t.desc || ''}`;
    const tagWrap = document.createElement('div');
    (t.tags||[]).slice(0,6).forEach(tag=>{ const sp=document.createElement('span'); sp.className='miniTag'; sp.textContent=tag; sp.style.marginRight='6px'; sp.style.fontSize='11px'; sp.style.padding='4px'; sp.style.background='#1fa4cc75'; sp.style.borderRadius='6px'; tagWrap.appendChild(sp); });
    left.appendChild(title); left.appendChild(meta); left.appendChild(tagWrap);

    const right = document.createElement('div'); right.className='taskActions';
    const badge = document.createElement('span'); badge.className = 'badge ' + (t.status==='pending' ? 'badge-pending' : t.status==='inprogress' ? 'badge-inprogress' : 'badge-completed');
    badge.textContent = t.status;
    const pr = document.createElement('div'); pr.style.fontSize='11px'; pr.style.marginTop='6px'; pr.textContent = 'Priority: ' + (t.priority || 'medium');

    const btnToggle = document.createElement('button'); btnToggle.textContent='↻'; btnToggle.title='Toggle status'; btnToggle.onclick = ()=>toggleStatus(t.id);
    const btnEdit = document.createElement('button'); btnEdit.textContent='Edit'; btnEdit.onclick = ()=>editTask(t.id);
    const btnDel = document.createElement('button'); btnDel.textContent='Delete'; btnDel.onclick = ()=>deleteTask(t.id);

    right.appendChild(badge); right.appendChild(pr); right.appendChild(btnToggle); right.appendChild(btnEdit); right.appendChild(btnDel);

    if(t.subtasks && t.subtasks.length){
      const ul = document.createElement('ul'); ul.style.paddingLeft='16px'; ul.style.marginTop='8px';
      t.subtasks.forEach((s,i)=>{ const li=document.createElement('li'); li.style.fontSize='13px'; const chk=document.createElement('input'); chk.type='checkbox'; chk.checked=!!s.done; chk.onclick = ()=>markSubtask(t.id,i); li.appendChild(chk); const span=document.createElement('span'); span.textContent=' '+s.text; li.appendChild(span); ul.appendChild(li); });
      left.appendChild(ul);
    }

    card.appendChild(left); card.appendChild(right);
    container.appendChild(card);
  }
  renderedCount = end;
  els.infiniteLoader.textContent = (renderedCount < list.length) ? 'Click to load more...' : (list.length===0 ? 'No tasks — add one!' : 'All tasks loaded');
}

function updateProgress(){
  const total = tasks.length;
  const done = tasks.filter(x=>x.status==='completed').length;
  const pct = total === 0 ? 0 : Math.round((done/total)*100);
  els.progressBar.style.width = pct + '%';
  els.progressText.textContent = `${done}/${total} tasks completed — ${pct}%`;
}

function renderAll(){
  renderedCount = 0;
  renderTasks();
  updateProgress();
  refreshCalendar();
}

// calendar (FullCalendar)
function initCalendar(){
  const calEl = document.getElementById('calendar');
  calendar = new FullCalendar.Calendar(calEl, {
    initialView: 'dayGridMonth',
    editable: true,
    droppable: false,
    eventDrop: function(info){
      const id = info.event.extendedProps.taskId;
      const newDate = info.event.startStr.slice(0,10);
      const idx = tasks.findIndex(t=>t.id===id);
      if(idx>-1){ tasks[idx].deadline = newDate; save(); scheduleRender(); }
    },
    eventClick: function(info){
      const id = info.event.extendedProps.taskId;
      const t = tasks.find(x=>x.id===id);
      if(t) alert(`${t.title}\n\n${t.desc || ''}\n\nDeadline: ${t.deadline}\nStatus: ${t.status}`);
    }
  });
  calendar.render();
  refreshCalendar();
}

function refreshCalendar(){
  if(!calendar) return;
  calendar.removeAllEvents();
  tasks.forEach(t=>{
    if(t.deadline) calendar.addEvent({ title: t.title + (t.status==='completed' ? ' ✓' : ''), start: t.deadline, allDay:true, extendedProps:{ taskId: t.id }, backgroundColor: t.status==='completed' ? '#8bd39e' : t.status==='inprogress' ? '#4a8cff' : '#f3b46a' });
  });
}

// import/export
function exportJSON(){
  const data = JSON.stringify(tasks, null, 2);
  const blob = new Blob([data], {type:'application/json'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = 'tasks_export.json'; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}
function importJSON(file){
  const reader = new FileReader();
  reader.onload = e=>{
    try{
      const arr = JSON.parse(e.target.result);
      if(!Array.isArray(arr)) throw new Error('Invalid file');
      // merge with current tasks (avoid id collisions)
      arr.forEach(t=>{
        t.id = t.id || uid();
        tasks.unshift(t);
      });
      save(); scheduleRender(); alert('Imported '+arr.length+' tasks');
    }catch(err){ alert('Import failed: ' + err.message); }
  };
  reader.readAsText(file);
}

// PDF report
async function generateReport(){
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF();
  doc.setFontSize(16); doc.text('Student Task Manager — Report', 14, 20);
  doc.setFontSize(11); doc.text(`Generated: ${new Date().toLocaleString()}`, 14, 30);
  let y = 44;
  tasks.slice(0,200).forEach((t,i)=>{
    const line = `${i+1}. ${t.title} — ${t.deadline} — ${t.status}`;
    doc.text(line, 14, y); y+=6; if(y>280){ doc.addPage(); y=20; }
  });
  doc.save('task_report.pdf');
}

// quick actions
function completeTodays(){
  const today = new Date().toISOString().slice(0,10);
  tasks.forEach(t=>{ if(t.deadline === today) t.status = 'completed'; });
  save(); scheduleRender();
}
function clearCompleted(){
  if(!confirm('Delete ALL completed tasks?')) return;
  tasks = tasks.filter(t=>t.status !== 'completed');
  save(); scheduleRender(); refreshCalendar();
}

// simple debounce
function debounce(fn, wait){ let t; return (...a)=>{ clearTimeout(t); t=setTimeout(()=>fn(...a), wait); }; }

// initial wiring
els.form.addEventListener('submit', addOrUpdateTask);
els.clearBtn.addEventListener('click', ()=>{ editingId=null; els.form.reset(); els.saveBtn.textContent='Save Task'; });
els.filterStatus.addEventListener('change', scheduleRender);
els.sortBy.addEventListener('change', scheduleRender);
els.search.addEventListener('input', debounce(()=>scheduleRender(), 300));
els.exportBtn.addEventListener('click', exportJSON);
els.importBtn.addEventListener('click', ()=>els.importFile.click());
els.importFile.addEventListener('change', e=>{ const f = e.target.files[0]; if(f) importJSON(f); });
els.reportBtn.addEventListener('click', generateReport);
els.completeAllDue.addEventListener('click', ()=>{ completeTodays(); refreshCalendar(); });
els.clearCompleted.addEventListener('click', clearCompleted);
els.themeToggle.addEventListener('click', ()=>document.body.classList.toggle('dark'));
els.infiniteLoader.addEventListener('click', ()=>renderTasks());

// seed if empty
if(tasks.length === 0){
  tasks.push({ id: uid(), title: 'Math Assignment 1', desc: 'Chapter 3 problems', deadline: new Date(Date.now()+24*3600*1000).toISOString().slice(0,10), status: 'pending', priority:'high', tags:['math'], subtasks:[{text:'Q1-5',done:false}], created: new Date().toISOString() });
  tasks.push({ id: uid(), title: 'Group Presentation', desc: 'Slides & rehearsal', deadline: new Date().toISOString().slice(0,10), status: 'inprogress', priority:'medium', tags:['project'], subtasks:[], created: new Date().toISOString() });
  save();
}

// init
document.addEventListener('DOMContentLoaded', ()=>{
  initCalendar();
  renderAll();
});

// handle calendar init in async friendly way
function initCalendar(){
  try{
    initCalendarInternal();
  }catch(e){
    // FullCalendar global may not be ready instantly; safe fallback:
    setTimeout(()=>{ initCalendarInternal(); }, 200);
  }
}
function initCalendarInternal(){
  const el = document.getElementById('calendar');
  calendar = new FullCalendar.Calendar(el, {
    initialView: 'dayGridMonth',
    editable: true,
    eventDrop: function(info){
      const id = info.event.extendedProps.taskId;
      const newDate = info.event.startStr.slice(0,10);
      const idx = tasks.findIndex(t=>t.id===id);
      if(idx>-1){ tasks[idx].deadline = newDate; save(); scheduleRender(); }
    },
    eventClick: function(info){
      const id = info.event.extendedProps.taskId;
      const t = tasks.find(x=>x.id===id);
      if(t) alert(`${t.title}\n\n${t.desc || ''}\n\nDeadline: ${t.deadline}\nStatus: ${t.status}`);
    }
  });
  calendar.render();
  refreshCalendar();
}
