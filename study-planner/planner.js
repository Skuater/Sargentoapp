#!/usr/bin/env node
/**
 * GENERADOR DE CALENDARIO DE ESTUDIO PERSONALIZADO
 * Basado en la curva del olvido de Ebbinghaus, ratio de preguntas por examen
 * y la metodología de SargentoApp (R0-R7).
 *
 * Uso: node planner.js
 * Requiere: ANTHROPIC_API_KEY en variables de entorno o fichero .env
 */

'use strict';

const Anthropic = require('@anthropic-ai/sdk');
const readline = require('readline');
const fs = require('fs');
const path = require('path');

// ─── Cargar .env si existe ────────────────────────────────────────────────────
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, 'utf-8').split('\n');
  for (const line of lines) {
    const [key, ...rest] = line.split('=');
    if (key && rest.length) {
      process.env[key.trim()] = rest.join('=').trim();
    }
  }
}

// ─── Colores ANSI ─────────────────────────────────────────────────────────────
const C = {
  reset:  '\x1b[0m',
  bold:   '\x1b[1m',
  cyan:   '\x1b[36m',
  yellow: '\x1b[33m',
  green:  '\x1b[32m',
  red:    '\x1b[31m',
  dim:    '\x1b[2m',
  blue:   '\x1b[34m',
  magenta:'\x1b[35m',
};

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

// ─── Utilidades ───────────────────────────────────────────────────────────────
function ask(question) {
  return new Promise(resolve => rl.question(question, ans => resolve(ans.trim())));
}

function print(msg = '') { process.stdout.write(msg + '\n'); }
function printBold(msg) { print(`${C.bold}${msg}${C.reset}`); }
function printCyan(msg) { print(`${C.cyan}${msg}${C.reset}`); }
function printGreen(msg) { print(`${C.green}${msg}${C.reset}`); }
function printYellow(msg) { print(`${C.yellow}${msg}${C.reset}`); }
function printDim(msg) { print(`${C.dim}${msg}${C.reset}`); }
function separator() { print(`${C.dim}${'─'.repeat(60)}${C.reset}`); }

async function askNum(question, min = 1, max = Infinity) {
  while (true) {
    const raw = await ask(question);
    const n = parseFloat(raw.replace(',', '.'));
    if (!isNaN(n) && n >= min && n <= max) return n;
    printYellow(`  ⚠ Introduce un número entre ${min} y ${max}.`);
  }
}

async function askDate(question) {
  while (true) {
    const raw = await ask(question);
    const d = new Date(raw);
    if (!isNaN(d.getTime()) && raw.match(/^\d{4}-\d{2}-\d{2}$/)) return raw;
    printYellow('  ⚠ Formato esperado: YYYY-MM-DD (ej: 2027-06-01)');
  }
}

async function askChoice(question, options) {
  print(question);
  options.forEach((o, i) => print(`  ${C.cyan}${i + 1}${C.reset}. ${o}`));
  while (true) {
    const raw = await ask(`  Elige (1-${options.length}): `);
    const n = parseInt(raw);
    if (n >= 1 && n <= options.length) return n - 1;
    printYellow(`  ⚠ Elige una opción entre 1 y ${options.length}.`);
  }
}

// ─── Pantalla de bienvenida ───────────────────────────────────────────────────
function showWelcome() {
  print();
  print(`${C.bold}${C.cyan}╔══════════════════════════════════════════════════════════╗${C.reset}`);
  print(`${C.bold}${C.cyan}║   GENERADOR DE CALENDARIO DE ESTUDIO CON IA              ║${C.reset}`);
  print(`${C.bold}${C.cyan}║   Curva del Olvido + Ratio de Preguntas + Claude Opus    ║${C.reset}`);
  print(`${C.bold}${C.cyan}╚══════════════════════════════════════════════════════════╝${C.reset}`);
  print();
  printDim('  Basado en la metodología de SargentoApp (R0-R7)');
  printDim('  Algoritmo de Ebbinghaus · Repetición espaciada SM-2');
  print();
}

// ─── Recopilación de datos del usuario ───────────────────────────────────────
async function collectExamInfo() {
  separator();
  printBold('PASO 1 — INFORMACIÓN DEL EXAMEN');
  separator();

  const name = await ask('  Nombre del examen (ej: Sargento GC 2027): ');
  const date = await askDate('  Fecha del examen (YYYY-MM-DD): ');
  const startDate = await askDate('  Fecha de inicio del estudio (YYYY-MM-DD): ');

  const startMs = new Date(startDate).getTime();
  const examMs  = new Date(date).getTime();
  const totalDays = Math.floor((examMs - startMs) / 86400000);

  if (totalDays <= 0) {
    printYellow('  ⚠ La fecha del examen debe ser posterior a la fecha de inicio.');
    process.exit(1);
  }

  printGreen(`  → ${totalDays} días disponibles para estudiar.`);

  return { name, date, startDate, totalDays };
}

async function collectStudyCapacity() {
  separator();
  printBold('PASO 2 — CAPACIDAD DE ESTUDIO');
  separator();

  const hoursPerDay = await askNum('  Horas de estudio por día (ej: 2.5): ', 0.5, 16);
  const daysPerWeek = await askNum('  Días de estudio por semana (1-7): ', 1, 7);

  const levelIdx = await askChoice(
    '\n  Nivel educativo / experiencia previa con esta materia:',
    [
      'Básico — poca base, necesito más tiempo',
      'Medio — tengo algo de base',
      'Avanzado — domino bien la materia',
    ]
  );
  const levels = ['básico', 'medio', 'avanzado'];
  const level = levels[levelIdx];

  return { hoursPerDay, daysPerWeek, level };
}

async function collectTopics() {
  separator();
  printBold('PASO 3 — TEMARIO');
  separator();
  printDim('  Introduce los temas uno a uno. Escribe "fin" en el nombre para terminar.');
  print();

  const topics = [];
  let i = 1;

  while (true) {
    print(`${C.bold}  Tema ${i}${C.reset}`);
    const topicName = await ask('    Nombre del tema: ');
    if (topicName.toLowerCase() === 'fin') break;
    if (!topicName) continue;

    const pages     = await askNum('    Número de páginas: ', 1, 2000);
    const questions = await askNum('    Preguntas en el examen (0 si no sabes): ', 0, 500);

    const diffIdx = await askChoice('    Dificultad:', [
      'Baja — contenido descriptivo / memorístico',
      'Media — requiere comprensión y análisis',
      'Alta — jurídico complejo / muchos artículos',
    ]);
    const difficulties = ['baja', 'media', 'alta'];

    topics.push({
      id: i,
      name: topicName,
      pages,
      questions,
      difficulty: difficulties[diffIdx],
    });

    printGreen(`    ✓ Tema "${topicName}" añadido.`);
    print();
    i++;
  }

  if (topics.length === 0) {
    printYellow('  ⚠ No has introducido ningún tema. Saliendo.');
    process.exit(1);
  }

  printGreen(`  → ${topics.length} temas cargados.`);
  return topics;
}

// ─── Construcción del prompt para Claude ─────────────────────────────────────
function buildPrompt(exam, capacity, topics) {
  const totalPages = topics.reduce((s, t) => s + t.pages, 0);
  const totalQuestions = topics.reduce((s, t) => s + t.questions, 0);
  const effectiveDays = Math.floor(
    exam.totalDays * (capacity.daysPerWeek / 7)
  );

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
Aplica repasos espaciados según el modelo Ebbinghaus. Cada tema tiene sus propias sesiones de repaso:
- R0: día de estudio inicial (lectura + esquema)
- R1: 1 día después (repaso rápido 20min)
- R2: 3 días después (test tipo examen)
- R3: 7 días después (repaso + preguntas)
- R4: 14 días después (repaso rápido)
- R5: 30 días después (simulacro parcial)
- R6: 60 días después (repaso integrador)
- R7: última semana antes del examen (repaso final)

### Cálculo de días por tema
Usa esta fórmula base y ajusta según dificultad y nivel:
- Días base = (páginas / 30) + (preguntas * 0.1)
- Multiplicador dificultad: baja=0.8, media=1.0, alta=1.4
- Multiplicador nivel: básico=1.5, medio=1.0, avanzado=0.7
- Días finales = ceil(días_base * mult_dificultad * mult_nivel)
- Mínimo 1 día por tema, máximo limitado por días efectivos disponibles

### Ratio de preguntas
Los temas con más preguntas de examen tienen prioridad:
- Ordena los temas de mayor a menor peso (preguntas/total_preguntas).
- Asigna primero los temas con mayor peso.
- Si un tema tiene 0 preguntas conocidas, trátalo con peso neutro.

### Fases de estudio (como SargentoApp)
Divide el tiempo en fases:
1. FASE ADQUISICIÓN (60% del tiempo): estudio de nuevos temas
2. FASE CONSOLIDACIÓN (25% del tiempo): repasos R3-R5 + simulacros parciales
3. FASE REPASO FINAL (15% del tiempo): R6-R7, simulacros completos

### Checkpoints
Define 5-8 checkpoints a lo largo del calendario con hitos medibles.

## FORMATO DE SALIDA

Responde ÚNICAMENTE con un JSON válido con esta estructura exacta (sin markdown, sin texto adicional):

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
      "reviews": {
        "R0": number,
        "R1": number,
        "R2": number,
        "R3": number,
        "R4": number,
        "R5": number,
        "R6": number,
        "R7": number
      }
    }
  ],
  "phases": [
    {
      "id": number,
      "name": "string",
      "description": "string",
      "start_day": number,
      "end_day": number,
      "duration_days": number,
      "objective": "string"
    }
  ],
  "checkpoints": [
    {
      "id": number,
      "name": "string",
      "day": number,
      "date": "YYYY-MM-DD",
      "objective": "string",
      "success_criteria": "string"
    }
  ],
  "daily_schedule": [
    {
      "day": number,
      "date": "YYYY-MM-DD",
      "phase": "string",
      "activities": [
        {
          "type": "estudio_nuevo | repaso | simulacro | descanso",
          "topic_id": number,
          "topic_name": "string",
          "review_level": "R0 | R1 | R2 | R3 | R4 | R5 | R6 | R7 | null",
          "duration_hours": number,
          "description": "string"
        }
      ],
      "total_hours": number,
      "notes": "string"
    }
  ],
  "summary": {
    "topics_by_priority": [
      {
        "rank": number,
        "topic_id": number,
        "topic_name": "string",
        "weight_percent": number,
        "study_days": number,
        "reason": "string"
      }
    ],
    "key_recommendations": ["string"],
    "risk_alerts": ["string"],
    "study_rules": ["string"]
  }
}

IMPORTANTE:
- El campo daily_schedule debe incluir TODOS los días de estudio efectivos (no los días de descanso).
- Las fechas en daily_schedule deben ser fechas reales calculadas desde start_date, saltando los días no lectivos según days_per_week.
- Si el temario es muy extenso para daily_schedule completo, incluye los primeros 30 días detallados y resume el resto en un campo "schedule_note".
- Asegúrate de que el JSON sea válido y parseable.`;
}

// ─── Llamada a Claude con streaming ──────────────────────────────────────────
async function generatePlan(prompt) {
  const client = new Anthropic();

  separator();
  printBold('PASO 4 — GENERANDO PLAN CON CLAUDE OPUS...');
  separator();
  printDim('  Esto puede tardar 30-60 segundos...');
  print();

  let fullResponse = '';
  let dotCount = 0;

  process.stdout.write('  ');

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

  for await (const event of stream) {
    if (event.type === 'content_block_delta') {
      if (event.delta.type === 'text_delta') {
        fullResponse += event.delta.text;
        dotCount++;
        if (dotCount % 50 === 0) process.stdout.write('.');
      }
    }
  }

  print();
  print();
  return fullResponse;
}

// ─── Parsear y guardar JSON ───────────────────────────────────────────────────
function parseAndSave(raw, examName, startDate) {
  // Extraer JSON si viene envuelto en markdown
  let jsonStr = raw.trim();
  const fence = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) jsonStr = fence[1].trim();

  // Intentar parsear
  let plan;
  try {
    plan = JSON.parse(jsonStr);
  } catch (e) {
    // Intentar reparar JSON truncado buscando el último } válido
    const lastBrace = jsonStr.lastIndexOf('}');
    if (lastBrace > 0) {
      try {
        plan = JSON.parse(jsonStr.slice(0, lastBrace + 1) + '}');
        plan._truncated = true;
      } catch {
        throw new Error('No se pudo parsear el JSON generado por Claude.');
      }
    } else {
      throw new Error('Respuesta de Claude no es JSON válido.');
    }
  }

  // Guardar fichero
  const safeName = examName.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 40);
  const timestamp = new Date().toISOString().slice(0, 10);
  const filename = `plan_${safeName}_${timestamp}.json`;
  const outputPath = path.join(__dirname, filename);

  fs.writeFileSync(outputPath, JSON.stringify(plan, null, 2), 'utf-8');

  return { plan, outputPath, filename };
}

// ─── Mostrar resumen en consola ───────────────────────────────────────────────
function showSummary(plan, outputPath) {
  separator();
  printBold('RESUMEN DEL PLAN GENERADO');
  separator();
  print();

  const m = plan.metadata;
  if (m) {
    printCyan(`  📋 Examen: ${m.exam_name}`);
    print(`  📅 Fecha examen:     ${m.exam_date}`);
    print(`  🗓  Inicio estudio:   ${m.start_date}`);
    print(`  ⏳ Días totales:     ${m.total_days}`);
    print(`  📚 Días efectivos:   ${m.effective_study_days}`);
    print(`  🕐 Horas/día:        ${m.hours_per_day}h`);
    print(`  📖 Páginas totales:  ${m.total_pages}`);
    print(`  ❓ Preguntas examen: ${m.total_questions}`);
    print(`  🎓 Nivel:            ${m.educational_level}`);
  }

  print();

  // Fases
  if (plan.phases && plan.phases.length) {
    printBold('  FASES:');
    for (const f of plan.phases) {
      print(`  ${C.blue}[Fase ${f.id}]${C.reset} ${f.name}`);
      print(`    ${C.dim}Días ${f.start_day}-${f.end_day} (${f.duration_days} días)${C.reset}`);
      print(`    ${f.objective}`);
    }
    print();
  }

  // Checkpoints
  if (plan.checkpoints && plan.checkpoints.length) {
    printBold('  CHECKPOINTS:');
    for (const c of plan.checkpoints) {
      print(`  ${C.magenta}✦ ${c.name}${C.reset} — Día ${c.day} (${c.date})`);
      print(`    ${C.dim}${c.objective}${C.reset}`);
    }
    print();
  }

  // Temas por prioridad
  if (plan.summary && plan.summary.topics_by_priority) {
    printBold('  TEMAS POR PRIORIDAD:');
    for (const t of plan.summary.topics_by_priority.slice(0, 5)) {
      const bar = '█'.repeat(Math.round(t.weight_percent / 5));
      print(`  ${C.cyan}${String(t.rank).padStart(2)}.${C.reset} ${t.topic_name}`);
      print(`      ${C.green}${bar}${C.reset} ${t.weight_percent.toFixed(1)}% | ${t.study_days} días de estudio`);
    }
    if (plan.summary.topics_by_priority.length > 5) {
      printDim(`  ... y ${plan.summary.topics_by_priority.length - 5} temas más.`);
    }
    print();
  }

  // Recomendaciones
  if (plan.summary && plan.summary.key_recommendations) {
    printBold('  RECOMENDACIONES CLAVE:');
    for (const r of plan.summary.key_recommendations) {
      print(`  ${C.green}→${C.reset} ${r}`);
    }
    print();
  }

  // Alertas
  if (plan.summary && plan.summary.risk_alerts && plan.summary.risk_alerts.length) {
    printBold('  ⚠ ALERTAS:');
    for (const a of plan.summary.risk_alerts) {
      print(`  ${C.yellow}⚠${C.reset} ${a}`);
    }
    print();
  }

  // Reglas de estudio
  if (plan.summary && plan.summary.study_rules && plan.summary.study_rules.length) {
    printBold('  REGLAS DE ESTUDIO:');
    for (const r of plan.summary.study_rules) {
      print(`  ${C.dim}•${C.reset} ${r}`);
    }
    print();
  }

  // Primeros días
  if (plan.daily_schedule && plan.daily_schedule.length) {
    const preview = plan.daily_schedule.slice(0, 3);
    printBold('  PRIMEROS DÍAS DEL PLAN:');
    for (const day of preview) {
      print(`  ${C.bold}Día ${day.day}${C.reset} (${day.date}) — ${day.phase}`);
      if (day.activities) {
        for (const act of day.activities) {
          const icon = act.type === 'estudio_nuevo' ? '📖'
            : act.type === 'repaso' ? '🔄'
            : act.type === 'simulacro' ? '📝'
            : '😴';
          const review = act.review_level ? ` [${act.review_level}]` : '';
          print(`    ${icon} ${act.topic_name}${review} — ${act.duration_hours}h`);
          print(`       ${C.dim}${act.description}${C.reset}`);
        }
      }
    }
    print();
  }

  separator();
  printGreen(`  ✅ Plan guardado en: ${outputPath}`);
  separator();
  print();
}

// ─── Main ─────────────────────────────────────────────────────────────────────
async function main() {
  showWelcome();

  // Verificar API key
  if (!process.env.ANTHROPIC_API_KEY) {
    print(`${C.red}  ERROR: No se encontró ANTHROPIC_API_KEY.${C.reset}`);
    print('  Crea un fichero .env con: ANTHROPIC_API_KEY=tu_clave');
    print('  O exporta la variable: export ANTHROPIC_API_KEY=tu_clave');
    process.exit(1);
  }

  try {
    // Recopilar datos
    const exam     = await collectExamInfo();
    const capacity = await collectStudyCapacity();
    const topics   = await collectTopics();

    // Construir prompt y llamar a Claude
    const prompt = buildPrompt(exam, capacity, topics);
    const rawResponse = await generatePlan(prompt);

    // Parsear y guardar
    printBold('  Procesando respuesta...');
    const { plan, outputPath } = parseAndSave(rawResponse, exam.name, exam.startDate);

    // Mostrar resumen
    showSummary(plan, outputPath);

  } catch (err) {
    print();
    print(`${C.red}  ERROR: ${err.message}${C.reset}`);
    if (process.env.DEBUG) {
      console.error(err);
    }
    process.exit(1);
  } finally {
    rl.close();
  }
}

main();
