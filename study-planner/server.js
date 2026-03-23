'use strict';

const express = require('express');
const path    = require('path');
const fs      = require('fs');
const Anthropic = require('@anthropic-ai/sdk');

// ─── Cargar .env ──────────────────────────────────────────────────────────────
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf-8').split('\n')) {
    const [key, ...rest] = line.split('=');
    if (key && rest.length) process.env[key.trim()] = rest.join('=').trim();
  }
}

const app  = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ─── Construcción del prompt (igual que planner.js) ───────────────────────────
function buildPrompt(exam, capacity, topics) {
  const totalPages     = topics.reduce((s, t) => s + t.pages, 0);
  const totalQuestions = topics.reduce((s, t) => s + t.questions, 0);
  const effectiveDays  = Math.floor(exam.totalDays * (capacity.daysPerWeek / 7));

  return `Eres un experto en planificación de estudios y aprendizaje acelerado.
Debes generar un CALENDARIO DE ESTUDIO PERSONALIZADO en formato JSON estructurado.

## DATOS DEL USUARIO

**Examen:** ${exam.name}
**Fecha examen:** ${exam.date}
**Fecha inicio:** ${exam.startDate}
**Días totales disponibles:** ${exam.totalDays}
**Días efectivos de estudio (${capacity.daysPerWeek} días/semana):** ${effectiveDays}
**Horas de estudio por día:** ${capacity.hoursPerDay}h
**Nivel educativo:** ${capacity.level}
**Total páginas del temario:** ${totalPages}
**Total preguntas del examen:** ${totalQuestions}

## TEMAS
${topics.map(t =>
  `- ID ${t.id}: "${t.name}" | ${t.pages} págs | ${t.questions} preguntas de examen | dificultad: ${t.difficulty}`
).join('\n')}

## METODOLOGÍA A APLICAR

### Curva del Olvido de Ebbinghaus
- R0: día de estudio inicial (lectura + esquema)
- R1: 1 día después (repaso rápido 20min)
- R2: 3 días después (test tipo examen)
- R3: 7 días después (repaso + preguntas)
- R4: 14 días después (repaso rápido)
- R5: 30 días después (simulacro parcial)
- R6: 60 días después (repaso integrador)
- R7: última semana antes del examen (repaso final)

### Cálculo de días por tema
- Días base = (páginas / 30) + (preguntas * 0.1)
- Multiplicador dificultad: baja=0.8, media=1.0, alta=1.4
- Multiplicador nivel: básico=1.5, medio=1.0, avanzado=0.7
- Días finales = ceil(días_base * mult_dificultad * mult_nivel)

### Ratio de preguntas
Los temas con más preguntas de examen tienen prioridad.

### Fases de estudio
1. FASE ADQUISICIÓN (60% del tiempo)
2. FASE CONSOLIDACIÓN (25% del tiempo)
3. FASE REPASO FINAL (15% del tiempo)

### Checkpoints
Define 5-8 checkpoints con hitos medibles.

## FORMATO DE SALIDA

Responde ÚNICAMENTE con un JSON válido con esta estructura (sin markdown, sin texto adicional):

{
  "metadata": {
    "exam_name": "string",
    "exam_date": "YYYY-MM-DD",
    "start_date": "YYYY-MM-DD",
    "total_days": number,
    "effective_study_days": number,
    "hours_per_day": number,
    "days_per_week": number,
    "educational_level": "string",
    "total_pages": number,
    "total_questions": number,
    "generated_at": "string"
  },
  "topics": [
    {
      "id": number,
      "name": "string",
      "pages": number,
      "questions": number,
      "difficulty": "string",
      "weight_percent": number,
      "study_days": number,
      "start_study_day": number,
      "reviews": { "R0": number, "R1": number, "R2": number, "R3": number, "R4": number, "R5": number, "R6": number, "R7": number }
    }
  ],
  "phases": [
    { "id": number, "name": "string", "description": "string", "start_day": number, "end_day": number, "duration_days": number, "objective": "string" }
  ],
  "checkpoints": [
    { "id": number, "name": "string", "day": number, "date": "YYYY-MM-DD", "objective": "string", "success_criteria": "string" }
  ],
  "daily_schedule": [
    {
      "day": number,
      "date": "YYYY-MM-DD",
      "phase": "string",
      "activities": [
        { "type": "estudio_nuevo | repaso | simulacro | descanso", "topic_id": number, "topic_name": "string", "review_level": "R0 | R1 | R2 | R3 | R4 | R5 | R6 | R7 | null", "duration_hours": number, "description": "string" }
      ],
      "total_hours": number,
      "notes": "string"
    }
  ],
  "summary": {
    "topics_by_priority": [
      { "rank": number, "topic_id": number, "topic_name": "string", "weight_percent": number, "study_days": number, "reason": "string" }
    ],
    "key_recommendations": ["string"],
    "risk_alerts": ["string"],
    "study_rules": ["string"]
  }
}

IMPORTANTE: Si el temario es muy extenso, incluye los primeros 30 días detallados en daily_schedule y añade un campo "schedule_note" con el resumen del resto.`;
}

// ─── POST /api/generate — genera el plan (SSE streaming) ─────────────────────
app.post('/api/generate', async (req, res) => {
  if (!process.env.ANTHROPIC_API_KEY) {
    return res.status(500).json({ error: 'ANTHROPIC_API_KEY no configurada en el servidor.' });
  }

  const { exam, capacity, topics } = req.body;
  if (!exam || !capacity || !topics || !topics.length) {
    return res.status(400).json({ error: 'Faltan datos requeridos.' });
  }

  // Calcular totalDays
  const startMs  = new Date(exam.startDate).getTime();
  const examMs   = new Date(exam.date).getTime();
  exam.totalDays = Math.floor((examMs - startMs) / 86400000);

  if (exam.totalDays <= 0) {
    return res.status(400).json({ error: 'La fecha del examen debe ser posterior a la fecha de inicio.' });
  }

  // SSE headers
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const send = (type, data) => res.write(`data: ${JSON.stringify({ type, data })}\n\n`);

  try {
    const client = new Anthropic();
    const prompt = buildPrompt(exam, capacity, topics);

    send('status', 'Conectando con Claude...');

    const stream = await client.messages.stream({
      model: 'claude-opus-4-6',
      max_tokens: 16000,
      thinking: { type: 'adaptive' },
      messages: [{ role: 'user', content: prompt }],
      system: `Eres un experto en planificación pedagógica y preparación de oposiciones.
Siempre respondes con JSON válido y bien estructurado.
Nunca añades texto fuera del JSON.
Eres preciso con las fechas y los cálculos numéricos.`,
    });

    send('status', 'Generando plan... (puede tardar 30-60 segundos)');

    let fullResponse = '';
    let charCount = 0;

    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        fullResponse += event.delta.text;
        charCount += event.delta.text.length;
        if (charCount % 200 === 0) send('progress', charCount);
      }
    }

    send('status', 'Procesando respuesta...');

    // Parsear JSON
    let jsonStr = fullResponse.trim();
    const fence = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fence) jsonStr = fence[1].trim();

    let plan;
    try {
      plan = JSON.parse(jsonStr);
    } catch {
      const lastBrace = jsonStr.lastIndexOf('}');
      if (lastBrace > 0) {
        plan = JSON.parse(jsonStr.slice(0, lastBrace + 1) + '}');
        plan._truncated = true;
      } else {
        throw new Error('Respuesta de Claude no es JSON válido.');
      }
    }

    // Guardar fichero
    const safeName = exam.name.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 40);
    const timestamp = new Date().toISOString().slice(0, 10);
    const filename = `plan_${safeName}_${timestamp}.json`;
    fs.writeFileSync(path.join(__dirname, filename), JSON.stringify(plan, null, 2), 'utf-8');

    send('done', { plan, filename });
    res.end();

  } catch (err) {
    send('error', err.message);
    res.end();
  }
});

// ─── GET /api/plans — lista planes guardados ──────────────────────────────────
app.get('/api/plans', (req, res) => {
  const files = fs.readdirSync(__dirname)
    .filter(f => f.startsWith('plan_') && f.endsWith('.json'))
    .map(f => ({ filename: f, mtime: fs.statSync(path.join(__dirname, f)).mtime }))
    .sort((a, b) => b.mtime - a.mtime)
    .map(f => f.filename);
  res.json(files);
});

// ─── GET /api/plans/:filename — descarga un plan ─────────────────────────────
app.get('/api/plans/:filename', (req, res) => {
  const file = path.join(__dirname, req.params.filename);
  if (!fs.existsSync(file) || !req.params.filename.startsWith('plan_')) {
    return res.status(404).json({ error: 'Plan no encontrado.' });
  }
  res.download(file);
});

app.listen(PORT, () => {
  console.log(`\n  Servidor iniciado en http://localhost:${PORT}\n`);
});
