/*
  Lógica modular:
  - Cada sección .para-box tiene un canvas.overlay donde se pintan los trazos.
  - Los trazos se guardan normalizados (0..1) respecto al tamaño del canvas.
  - Estructura de stroke: { id, paraId, color, width, composite, points:[{x,y}], ts }
  - Storage key: 'laberinto_highlights_v1'
*/
(() => {
  const STORAGE_KEY = 'laberinto_highlights_v1';

  const state = {
    tool: 'pencil', // 'pencil' | 'eraser'
    color: '#FFEB3B',
    width: 22,
    opacity: 0.45, // 0..1
    isDrawing: false,
    currentStroke: null,
    strokes: [],
    canvases: new Map()
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function uid(prefix = '') {
    return prefix + Math.random().toString(36).slice(2, 9);
  }

  function initCanvases() {
    const boxes = $$('.para-box');
    boxes.forEach(box => {
      const paraId = box.dataset.id;
      // ensure content exists (index.html should have h2, p and canvas)
      let canvas = box.querySelector('.overlay');
      if (!canvas) {
        canvas = document.createElement('canvas');
        canvas.className = 'overlay';
        box.appendChild(canvas);
      }
      const ctx = canvas.getContext('2d', { alpha: true });
      canvas.dataset.paraId = paraId;
      state.canvases.set(paraId, { canvas, ctx, box });

      // pointer events
      canvas.addEventListener('pointerdown', onPointerDown);
      canvas.addEventListener('pointermove', onPointerMove);
      canvas.addEventListener('pointerleave', onPointerUp);
      canvas.addEventListener('pointerenter', () => updateCursorClass(canvas));
    });

    // global pointerup
    window.addEventListener('pointerup', onPointerUp);

    // initial sizing for high-DPI
    state.canvases.forEach(({ canvas, ctx }) => fitCanvasHighDPI(canvas, ctx));
  }

  function fitCanvasHighDPI(canvas, ctx) {
    const ratio = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.round(rect.width * ratio);
    canvas.height = Math.round(rect.height * ratio);
    canvas.style.width = `${rect.width}px`;
    canvas.style.height = `${rect.height}px`;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  function onPointerDown(e) {
    if (e.button !== 0) return;
    e.preventDefault();
    const canvas = e.currentTarget;
    canvas.setPointerCapture?.(e.pointerId);
    state.isDrawing = true;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    state.currentStroke = {
      id: uid('s_'),
      paraId: canvas.dataset.paraId,
      color: state.tool === 'pencil' ? state.color : '#000000',
      width: state.tool === 'pencil' ? state.width : state.width * 1.6,
      opacity: state.tool === 'pencil' ? state.opacity : 1,
      composite: state.tool === 'pencil' ? 'source-over' : 'destination-out',
      points: [{ x: x / rect.width, y: y / rect.height }],
      ts: Date.now()
    };
  }

  function onPointerMove(e) {
    if (!state.isDrawing || !state.currentStroke) return;
    const canvas = e.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    state.currentStroke.points.push({ x: x / rect.width, y: y / rect.height });
    drawStrokeIncremental(canvas, state.currentStroke);
  }

  function onPointerUp(e) {
    if (!state.isDrawing) return;
    state.isDrawing = false;
    if (state.currentStroke && state.currentStroke.points.length > 0) {
      state.strokes.push(state.currentStroke);
      saveToStorage();
      redrawPara(state.currentStroke.paraId);
    }
    state.currentStroke = null;
  }

  function drawStrokeIncremental(canvas, stroke) {
    const info = state.canvases.get(canvas.dataset.paraId);
    if (!info) return;
    const { ctx } = info;
    const pts = stroke.points;
    if (pts.length < 2) return;
    const rect = canvas.getBoundingClientRect();
    const prev = pts[pts.length - 2];
    const last = pts[pts.length - 1];
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = stroke.color;
    ctx.globalCompositeOperation = stroke.composite;
    ctx.globalAlpha = typeof stroke.opacity === 'number' ? stroke.opacity : 1;
    ctx.lineWidth = stroke.width;
    ctx.beginPath();
    ctx.moveTo(prev.x * rect.width, prev.y * rect.height);
    ctx.lineTo(last.x * rect.width, last.y * rect.height);
    ctx.stroke();
    ctx.restore();
  }

  function redrawPara(paraId) {
    const info = state.canvases.get(paraId);
    if (!info) return;
    const { canvas, ctx } = info;

    // clear full buffer safely (considering transforms)
    ctx.save();
    ctx.setTransform(1,0,0,1,0,0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();

    const rect = canvas.getBoundingClientRect();
    const paraStrokes = state.strokes.filter(s => s.paraId === paraId);
    paraStrokes.forEach(s => {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = s.color;
      ctx.globalCompositeOperation = s.composite || 'source-over';
      ctx.globalAlpha = typeof s.opacity === 'number' ? s.opacity : 1;
      ctx.lineWidth = s.width;
      ctx.beginPath();
      s.points.forEach((p, i) => {
        const x = p.x * rect.width;
        const y = p.y * rect.height;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.restore();
    });
  }

  function redrawAll() {
    state.canvases.forEach((_, paraId) => redrawPara(paraId));
  }

  function saveToStorage() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.strokes));
    } catch (err) {
      console.warn('No se pudo guardar en localStorage', err);
    }
  }

  function loadFromStorage() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const loaded = JSON.parse(raw);
      if (Array.isArray(loaded)) state.strokes = loaded;
    } catch (err) {
      console.warn('Error leyendo storage', err);
    }
  }

  function syncCanvasSizes() {
    state.canvases.forEach(({ canvas, ctx }) => fitCanvasHighDPI(canvas, ctx));
    redrawAll();
  }
  window.addEventListener('resize', debounce(syncCanvasSizes, 150));

  // CURSOR helpers (dynamic colored cursor)
  function createMarkerCursor(color) {
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='28' height='28'><rect x='3' y='3' rx='5' ry='5' width='22' height='20' fill='${color}' stroke='%23222' stroke-opacity='0.18' stroke-width='1'/><rect x='8' y='20' width='12' height='4' fill='%23000' fill-opacity='0.10' rx='1'/></svg>`;
    return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}") 8 8, auto`;
  }
  function createEraserCursor() {
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='28' height='28'><rect x='4' y='6' rx='3' ry='3' width='20' height='10' fill='%23eee' stroke='%23999' stroke-width='1'/></svg>`;
    return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}") 8 8, auto`;
  }
  function updateCursorForAll() {
    state.canvases.forEach(({ canvas }) => {
      if (state.tool === 'pencil') canvas.style.cursor = createMarkerCursor(state.color);
      else canvas.style.cursor = createEraserCursor();
    });
  }
  function updateCursorClass(canvas) {
    if (state.tool === 'pencil') canvas.style.cursor = createMarkerCursor(state.color);
    else canvas.style.cursor = createEraserCursor();
  }

  function initUI() {
    $('#tool-pencil').addEventListener('click', () => setTool('pencil'));
    $('#tool-eraser').addEventListener('click', () => setTool('eraser'));
    $('#undo').addEventListener('click', undoLast);
    $('#clear-all').addEventListener('click', clearAll);
    const exportBtn = $('#export-pdf');
    if (exportBtn) exportBtn.addEventListener('click', exportToPDF);

    $$('#color-palette .color').forEach(btn => {
      btn.addEventListener('click', () => {
        $$('#color-palette .color').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        state.color = btn.dataset.color;
        updateCursorForAll();
      });
    });

    const range = document.getElementById('opacity-range');
    const label = document.getElementById('opacity-value');
    if (range && label) {
      label.textContent = `${Math.round(state.opacity * 100)}%`;
      range.value = String(Math.round(state.opacity * 100));
      range.addEventListener('input', (ev) => {
        const v = Number(ev.target.value);
        state.opacity = v / 100;
        label.textContent = `${v}%`;
      });
    }

    // ensure cursor updates when entering overlays
    document.querySelectorAll('.overlay').forEach(c => {
      c.addEventListener('pointerenter', () => updateCursorClass(c));
    });

    // Manejo de la transición entre la pantalla de instrucciones y el menú
    document.getElementById('next-button').addEventListener('click', () => {
      const introScreen = document.getElementById('intro-screen');
      introScreen.style.opacity = 0; // Desvanecer la pantalla de introducción
      setTimeout(() => {
        introScreen.style.display = 'none'; // Ocultar después de la animación
      }, 500); // Tiempo de la animación
    });
  }

  function setTool(toolName) {
    state.tool = toolName;
    $('#tool-pencil').classList.toggle('active', toolName === 'pencil');
    $('#tool-eraser').classList.toggle('active', toolName === 'eraser');
    updateCursorForAll();
  }

  function undoLast() {
    if (!state.strokes.length) return;
    const last = state.strokes.pop();
    saveToStorage();
    redrawPara(last.paraId);
  }

  function clearAll() {
    if (!confirm('Borrar todos los resaltados?')) return;
    state.strokes = [];
    saveToStorage();
    redrawAll();
  }

  async function exportToPDF() {
    const el = document.getElementById('app');
    try {
      const canvas = await html2canvas(el, { scale: 2, backgroundColor: null, useCORS: true });
      const imgData = canvas.toDataURL('image/png');
      const { jsPDF } = window.jspdf;
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'px', format: [canvas.width, canvas.height] });
      pdf.addImage(imgData, 'PNG', 0, 0, canvas.width, canvas.height);
      pdf.save('resaltados.pdf');
    } catch (err) {
      console.error('Error exportando PDF', err);
      alert('No fue posible exportar a PDF: revisar consola.');
    }
  }

  function debounce(fn, t = 100) {
    let id;
    return (...a) => {
      clearTimeout(id);
      id = setTimeout(() => fn(...a), t);
    };
  }

  function bootstrap() {
    initCanvases();
    initUI();
    loadFromStorage();
    updateCursorForAll();
    setTimeout(() => redrawAll(), 50);
    window.addEventListener('beforeunload', saveToStorage);
  }

  document.addEventListener('DOMContentLoaded', bootstrap);
})();