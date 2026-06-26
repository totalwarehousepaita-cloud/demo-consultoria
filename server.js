require('dotenv').config();
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const sqlite3 = require('sqlite3').verbose();
const jwt = require('jsonwebtoken');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const questions = require('./questions.json');

const app = express();
const PORT = process.env.PORT || 3000;
const OWNER_PASSWORD = process.env.OWNER_PASSWORD || '05Team';
const JWT_SECRET = process.env.JWT_SECRET || 'change-this-secret-in-render';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

app.use(cors());
app.use(express.json({ limit: '30mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(UPLOAD_DIR));

const db = new sqlite3.Database(path.join(DATA_DIR, 'diagnostico.db'));
db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS evaluations (
    id TEXT PRIMARY KEY, created_at TEXT NOT NULL, empresa TEXT NOT NULL,
    contacto TEXT, correo TEXT, telefono TEXT, rubro TEXT, notas TEXT,
    firma TEXT, estado TEXT DEFAULT 'Nuevo', owner_notes TEXT DEFAULT ''
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS answers (
    id INTEGER PRIMARY KEY AUTOINCREMENT, evaluation_id TEXT NOT NULL, question_id INTEGER NOT NULL,
    grupo TEXT, criterio TEXT, punto TEXT, pregunta TEXT, respuesta INTEGER, comentario TEXT,
    evidence_filename TEXT, evidence_originalname TEXT, evidence_path TEXT,
    FOREIGN KEY(evaluation_id) REFERENCES evaluations(id)
  )`);
});

const storage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, UPLOAD_DIR),
  filename: (_, file, cb) => {
    const safe = file.originalname.replace(/[^\w.\-áéíóúÁÉÍÓÚñÑ ]/g, '_');
    cb(null, Date.now() + '_' + crypto.randomBytes(5).toString('hex') + '_' + safe);
  }
});
const upload = multer({ storage, limits: { fileSize: 25 * 1024 * 1024 } });

function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'No autorizado' });
  try { req.user = jwt.verify(token, JWT_SECRET); next(); }
  catch { return res.status(401).json({ error: 'Sesión inválida' }); }
}
function levelFromScore(s) { s = Number(s || 0); if (s <= .2) return 'Crítico'; if (s <= .4) return 'Bajo'; if (s <= .6) return 'Regular'; if (s <= .8) return 'Bueno'; return 'Óptimo'; }
function priorityFromScore(s) { s = Number(s || 0); if (s <= .2) return 'Urgente'; if (s <= .4) return 'Alta'; if (s <= .6) return 'Media'; if (s <= .8) return 'Baja'; return 'Control'; }
function actionFromScore(s) { s = Number(s || 0); if (s <= .2) return 'Intervenir de inmediato y documentar proceso'; if (s <= .4) return 'Diseñar plan correctivo de corto plazo'; if (s <= .6) return 'Estandarizar y capacitar al equipo'; if (s <= .8) return 'Reforzar controles e indicadores'; return 'Mantener y auditar buenas prácticas'; }
function summarize(rows) {
  const byGroup = {}, byCriterion = {};
  rows.forEach(r => {
    const score = Number(r.respuesta || 0) / 5;
    const g = r.grupo || 'Sin área', c = r.criterio || 'Sin criterio';
    byGroup[g] ??= { total:0, count:0, evidencias:0, brechas:0 };
    byGroup[g].total += score; byGroup[g].count++; if (r.evidence_path) byGroup[g].evidencias++; if (score <= .4) byGroup[g].brechas++;
    const k = `${g}|||${c}`; byCriterion[k] ??= { grupo:g, criterio:c, total:0, count:0, brechas:0 };
    byCriterion[k].total += score; byCriterion[k].count++; if (score <= .4) byCriterion[k].brechas++;
  });
  const groups = Object.entries(byGroup).map(([grupo,v]) => { const cumplimiento = v.count ? v.total/v.count : 0; return { grupo, cumplimiento, nivel:levelFromScore(cumplimiento), prioridad:priorityFromScore(cumplimiento), accion:actionFromScore(cumplimiento), preguntas:v.count, brechas:v.brechas, evidencias:v.evidencias }; }).sort((a,b)=>a.cumplimiento-b.cumplimiento);
  const criterios = Object.values(byCriterion).map(v => { const cumplimiento = v.count ? v.total/v.count : 0; return { grupo:v.grupo, criterio:v.criterio, cumplimiento, nivel:levelFromScore(cumplimiento), prioridad:priorityFromScore(cumplimiento), accion:actionFromScore(cumplimiento), brechas:v.brechas }; }).sort((a,b)=>a.cumplimiento-b.cumplimiento);
  const overall = rows.length ? rows.reduce((s,r)=>s+Number(r.respuesta||0)/5,0)/rows.length : 0;
  const gaps = rows.filter(r => Number(r.respuesta||0) <= 2).length;
  const evidences = rows.filter(r => r.evidence_path).length;
  const topWeak = criterios.slice(0,5);
  const topStrong = [...criterios].sort((a,b)=>b.cumplimiento-a.cumplimiento).slice(0,3);
  const executive = rows.length ? `La empresa alcanza un cumplimiento general de ${Math.round(overall*100)}% (${levelFromScore(overall)}). Las prioridades iniciales se concentran en ${topWeak.slice(0,3).map(x=>x.criterio).join(', ')}. Se recomienda iniciar la asesoría con un plan de acción por brechas críticas, responsables, fechas e indicadores de seguimiento.` : 'Aún no existen respuestas suficientes para generar resumen ejecutivo.';
  const actionPlan = topWeak.map((x,i)=>({ n:i+1, prioridad:x.prioridad, area:x.grupo, foco:x.criterio, accion:x.accion, plazo:i<2?'0-30 días':i<4?'31-60 días':'61-90 días' }));
  return { overall, nivel:levelFromScore(overall), prioridad:priorityFromScore(overall), accion:actionFromScore(overall), gaps, evidences, groups, criterios, topWeak, topStrong, executive, actionPlan };
}

app.get('/', (_, res) => res.redirect('/formulario.html'));
app.get('/api/questions', (_, res) => res.json(questions));

app.post('/api/submit', upload.any(), (req, res) => {
  try {
    const meta = JSON.parse(req.body.meta || '{}');
    const answers = JSON.parse(req.body.answers || '[]');
    if (!meta.empresa || !answers.length) return res.status(400).json({ error:'Falta empresa o respuestas' });
    const id = 'DX-' + new Date().toISOString().slice(0,10).replace(/-/g,'') + '-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    const createdAt = new Date().toISOString();
    db.serialize(() => {
      db.run(`INSERT INTO evaluations (id, created_at, empresa, contacto, correo, telefono, rubro, notas, firma, estado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [id, createdAt, meta.empresa, meta.contacto||'', meta.correo||'', meta.telefono||'', meta.rubro||'', meta.notas||'', meta.firma||'', 'Recibido']);
      const stmt = db.prepare(`INSERT INTO answers (evaluation_id, question_id, grupo, criterio, punto, pregunta, respuesta, comentario, evidence_filename, evidence_originalname, evidence_path) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      answers.forEach(a => {
        const q = questions.find(x => x.id === Number(a.question_id));
        const file = (req.files || []).find(f => f.fieldname === `evidence_${a.question_id}`);
        stmt.run([id, Number(a.question_id), q?.grupo||'', q?.criterio||'', q?.punto||'', q?.pregunta||'', Number(a.respuesta||0), a.comentario||'', file?.filename||'', file?.originalname||'', file ? `/uploads/${file.filename}` : '']);
      });
      stmt.finalize();
    });
    res.json({ ok:true, id });
  } catch(e) { res.status(500).json({ error:'No se pudo guardar', detail:e.message }); }
});

app.post('/api/owner/login', (req, res) => {
  if ((req.body || {}).password !== OWNER_PASSWORD) return res.status(401).json({ error:'Clave incorrecta' });
  res.json({ token: jwt.sign({ role:'owner' }, JWT_SECRET, { expiresIn:'12h' }) });
});
app.get('/api/owner/evaluations', auth, (_, res) => {
  db.all(`SELECT e.*, COUNT(a.id) respuestas, ROUND(AVG(a.respuesta)/5.0,4) cumplimiento,
          SUM(CASE WHEN a.respuesta <= 2 THEN 1 ELSE 0 END) brechas,
          SUM(CASE WHEN a.evidence_path <> '' THEN 1 ELSE 0 END) evidencias
          FROM evaluations e LEFT JOIN answers a ON e.id=a.evaluation_id GROUP BY e.id ORDER BY e.created_at DESC`, [], (err, rows) => {
    if (err) return res.status(500).json({ error:'Error listando' });
    res.json(rows.map(r => ({...r, nivel:levelFromScore(r.cumplimiento), prioridad:priorityFromScore(r.cumplimiento)})));
  });
});
app.get('/api/owner/evaluation/:id', auth, (req, res) => {
  db.get('SELECT * FROM evaluations WHERE id=?', [req.params.id], (err, evaluation) => {
    if (err || !evaluation) return res.status(404).json({ error:'No encontrado' });
    db.all('SELECT * FROM answers WHERE evaluation_id=? ORDER BY question_id', [req.params.id], (err2, answers) => {
      if (err2) return res.status(500).json({ error:'Error leyendo' });
      res.json({ evaluation, answers, summary:summarize(answers) });
    });
  });
});
app.patch('/api/owner/evaluation/:id', auth, (req, res) => {
  const { estado, owner_notes } = req.body || {};
  db.run('UPDATE evaluations SET estado=COALESCE(?, estado), owner_notes=COALESCE(?, owner_notes) WHERE id=?', [estado ?? null, owner_notes ?? null, req.params.id], err => err ? res.status(500).json({error:'No se pudo actualizar'}) : res.json({ok:true}));
});
app.delete('/api/owner/evaluation/:id', auth, (req, res) => {
  db.serialize(() => { db.run('DELETE FROM answers WHERE evaluation_id=?',[req.params.id]); db.run('DELETE FROM evaluations WHERE id=?',[req.params.id]); });
  res.json({ok:true});
});
app.get('/api/owner/evaluation/:id/csv', auth, (req, res) => {
  db.all('SELECT * FROM answers WHERE evaluation_id=? ORDER BY question_id', [req.params.id], (err, rows) => {
    if (err) return res.status(500).send('Error');
    const head = ['ID','Área','Criterio','Punto','Pregunta','Respuesta','Comentario','Evidencia'];
    const lines = [head.join(',')].concat(rows.map(r => [r.question_id,r.grupo,r.criterio,r.punto,r.pregunta,r.respuesta,r.comentario,r.evidence_path].map(v=>`"${String(v??'').replace(/"/g,'""')}"`).join(',')));
    res.setHeader('Content-Type','text/csv; charset=utf-8'); res.setHeader('Content-Disposition',`attachment; filename="${req.params.id}.csv"`); res.send('\ufeff'+lines.join('\n'));
  });
});
app.listen(PORT, () => console.log(`Diagnóstico Empresarial listo en puerto ${PORT}`));
