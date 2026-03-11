// JSON to Figma Plugin - Main Code
figma.showUI(__html__, {
  width: 420,
  height: 600,
  title: "JSON to Figma"
});

figma.ui.onmessage = async (msg) => {
  if (msg.type === 'create-from-json') {
    await handleCreateFromJson(msg.json, msg.options || {});
  } else if (msg.type === 'close') {
    figma.closePlugin();
  } else if (msg.type === 'notify') {
    figma.notify(msg.message, { timeout: 2000 });
  }
};

// ─── Main handler ──────────────────────────────────────────────────────────

async function handleCreateFromJson(jsonStr, options) {
  let data;
  try {
    data = JSON.parse(jsonStr);
  } catch (e) {
    figma.ui.postMessage({ type: 'error', message: `JSON 解析错误: ${e.message}` });
    return;
  }

  const nodes = Array.isArray(data) ? data : [data];
  const created = [];
  const errors = [];

  for (let i = 0; i < nodes.length; i++) {
    try {
      const node = await createNode(nodes[i]);
      if (node) {
        figma.currentPage.appendChild(node);
        // Offset multiple root nodes so they don't overlap
        if (i > 0 && created.length > 0) {
          const prev = created[created.length - 1];
          node.x = prev.x + prev.width + 40;
        }
        created.push(node);
      }
    } catch (e) {
      errors.push(`节点 ${i + 1}: ${e.message}`);
      console.error(`Error creating node ${i}:`, e);
    }
  }

  if (created.length > 0) {
    if (options.autoSelect !== false) {
      figma.currentPage.selection = created;
    }
    if (options.autoZoom !== false) {
      figma.viewport.scrollAndZoomIntoView(created);
    }
  }

  figma.ui.postMessage({
    type: 'success',
    count: created.length,
    errors: errors
  });
}

// ─── Node creation ─────────────────────────────────────────────────────────

async function createNode(data) {
  if (!data || typeof data !== 'object') throw new Error('节点必须是对象');
  if (!data.type) throw new Error('节点缺少 "type" 属性');

  const type = data.type.toUpperCase();
  let node = null;

  switch (type) {
    case 'FRAME':
    case 'COMPONENT': {
      node = figma.createFrame();
      await applyFrameProps(node, data);
      if (data.children && Array.isArray(data.children)) {
        for (const childData of data.children) {
          try {
            const child = await createNode(childData);
            if (child) node.appendChild(child);
          } catch (e) {
            console.error('子节点创建失败:', e);
          }
        }
      }
      break;
    }

    case 'GROUP': {
      const children = [];
      if (data.children && data.children.length > 0) {
        for (const childData of data.children) {
          const child = await createNode(childData);
          if (child) {
            figma.currentPage.appendChild(child);
            children.push(child);
          }
        }
      }
      if (children.length === 0) {
        // Groups need at least one child; use a placeholder
        const ph = figma.createRectangle();
        ph.resize(100, 100);
        ph.fills = [{ type: 'SOLID', color: { r: 0.9, g: 0.9, b: 0.9 } }];
        figma.currentPage.appendChild(ph);
        children.push(ph);
      }
      node = figma.group(children, figma.currentPage);
      applyBaseProps(node, data);
      return node;
    }

    case 'RECTANGLE': {
      node = figma.createRectangle();
      applyShapeProps(node, data);
      break;
    }

    case 'ELLIPSE': {
      node = figma.createEllipse();
      applyShapeProps(node, data);
      break;
    }

    case 'LINE': {
      node = figma.createLine();
      if (data.width !== undefined) node.resize(data.width, 0);
      applyBaseProps(node, data);
      break;
    }

    case 'TEXT': {
      node = figma.createText();
      await applyTextProps(node, data);
      break;
    }

    case 'VECTOR': {
      node = figma.createVector();
      applyShapeProps(node, data);
      if (data.vectorPaths) {
        try { node.vectorPaths = data.vectorPaths; } catch (e) {}
      }
      break;
    }

    case 'STAR': {
      node = figma.createStar();
      applyShapeProps(node, data);
      if (data.pointCount !== undefined) node.pointCount = data.pointCount;
      if (data.innerRadius !== undefined) node.innerRadius = data.innerRadius;
      break;
    }

    case 'POLYGON': {
      node = figma.createPolygon();
      applyShapeProps(node, data);
      if (data.pointCount !== undefined) node.pointCount = data.pointCount;
      break;
    }

    default:
      throw new Error(`不支持的节点类型: "${data.type}"`);
  }

  return node;
}

// ─── Property appliers ─────────────────────────────────────────────────────

function applyBaseProps(node, data) {
  if (data.name !== undefined) node.name = String(data.name);
  if (data.x !== undefined) node.x = Number(data.x) || 0;
  if (data.y !== undefined) node.y = Number(data.y) || 0;
  if (data.opacity !== undefined) node.opacity = Math.max(0, Math.min(1, Number(data.opacity)));
  if (data.visible !== undefined) node.visible = Boolean(data.visible);
  if (data.locked !== undefined) node.locked = Boolean(data.locked);
  if (data.rotation !== undefined) node.rotation = Number(data.rotation) || 0;

  if (data.fills !== undefined && 'fills' in node) {
    try { node.fills = parseFills(data.fills); } catch (e) { console.error('fills:', e); }
  }
  if (data.strokes !== undefined && 'strokes' in node) {
    try { node.strokes = parseFills(data.strokes); } catch (e) { console.error('strokes:', e); }
  }
  if (data.strokeWeight !== undefined && 'strokeWeight' in node) {
    node.strokeWeight = Number(data.strokeWeight) || 1;
  }
  if (data.strokeAlign !== undefined && 'strokeAlign' in node) {
    try { node.strokeAlign = data.strokeAlign; } catch (e) {}
  }
  if (data.strokeCap !== undefined && 'strokeCap' in node) {
    try { node.strokeCap = data.strokeCap; } catch (e) {}
  }
  if (data.strokeJoin !== undefined && 'strokeJoin' in node) {
    try { node.strokeJoin = data.strokeJoin; } catch (e) {}
  }
  if (data.dashPattern !== undefined && 'dashPattern' in node) {
    try { node.dashPattern = data.dashPattern; } catch (e) {}
  }
  if (data.effects !== undefined && 'effects' in node) {
    try { node.effects = parseEffects(data.effects); } catch (e) { console.error('effects:', e); }
  }
  if (data.blendMode !== undefined && 'blendMode' in node) {
    try { node.blendMode = data.blendMode; } catch (e) {}
  }
  if (data.constraints !== undefined && 'constraints' in node) {
    try { node.constraints = data.constraints; } catch (e) {}
  }
}

async function applyFrameProps(node, data) {
  const w = data.width !== undefined ? Number(data.width) : 100;
  const h = data.height !== undefined ? Number(data.height) : 100;
  node.resize(Math.max(1, w), Math.max(1, h));

  // Default white fill
  if (data.fills === undefined) {
    node.fills = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }];
  }

  applyBaseProps(node, data);

  // Corner radius
  applyCornerRadius(node, data);

  if (data.clipsContent !== undefined) node.clipsContent = Boolean(data.clipsContent);

  // Auto Layout
  if (data.layoutMode && data.layoutMode !== 'NONE') {
    node.layoutMode = data.layoutMode;
    if (data.primaryAxisSizingMode) node.primaryAxisSizingMode = data.primaryAxisSizingMode;
    if (data.counterAxisSizingMode) node.counterAxisSizingMode = data.counterAxisSizingMode;
    if (data.primaryAxisAlignItems) node.primaryAxisAlignItems = data.primaryAxisAlignItems;
    if (data.counterAxisAlignItems) node.counterAxisAlignItems = data.counterAxisAlignItems;
    if (data.paddingLeft !== undefined) node.paddingLeft = Number(data.paddingLeft);
    if (data.paddingRight !== undefined) node.paddingRight = Number(data.paddingRight);
    if (data.paddingTop !== undefined) node.paddingTop = Number(data.paddingTop);
    if (data.paddingBottom !== undefined) node.paddingBottom = Number(data.paddingBottom);
    if (data.itemSpacing !== undefined) node.itemSpacing = Number(data.itemSpacing);
    if (data.counterAxisSpacing !== undefined) {
      try { node.counterAxisSpacing = Number(data.counterAxisSpacing); } catch (e) {}
    }
  }
}

function applyShapeProps(node, data) {
  const w = data.width !== undefined ? Number(data.width) : 100;
  const h = data.height !== undefined ? Number(data.height) : 100;
  node.resize(Math.max(1, w), Math.max(1, h));
  applyBaseProps(node, data);
  applyCornerRadius(node, data);
}

function applyCornerRadius(node, data) {
  if (data.cornerRadius !== undefined) {
    try { node.cornerRadius = Number(data.cornerRadius); } catch (e) {}
  }
  if (data.topLeftRadius !== undefined) { try { node.topLeftRadius = Number(data.topLeftRadius); } catch (e) {} }
  if (data.topRightRadius !== undefined) { try { node.topRightRadius = Number(data.topRightRadius); } catch (e) {} }
  if (data.bottomLeftRadius !== undefined) { try { node.bottomLeftRadius = Number(data.bottomLeftRadius); } catch (e) {} }
  if (data.bottomRightRadius !== undefined) { try { node.bottomRightRadius = Number(data.bottomRightRadius); } catch (e) {} }
}

async function applyTextProps(node, data) {
  const fontFamily = (data.fontName && data.fontName.family) || data.fontFamily || 'Inter';
  let fontStyle = (data.fontName && data.fontName.style) || data.fontStyle || 'Regular';

  // Map numeric font weight to style name
  if (data.fontWeight && !data.fontStyle && !(data.fontName && data.fontName.style)) {
    const weightMap = { 100: 'Thin', 200: 'ExtraLight', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold', 900: 'Black' };
    fontStyle = weightMap[data.fontWeight] || 'Regular';
  }

  // Load font, fall back gracefully
  let loadedFamily = fontFamily;
  let loadedStyle = fontStyle;
  try {
    await figma.loadFontAsync({ family: fontFamily, style: fontStyle });
  } catch (e) {
    try {
      await figma.loadFontAsync({ family: 'Inter', style: 'Regular' });
      loadedFamily = 'Inter';
      loadedStyle = 'Regular';
    } catch (e2) {
      await figma.loadFontAsync({ family: 'Roboto', style: 'Regular' });
      loadedFamily = 'Roboto';
      loadedStyle = 'Regular';
    }
  }

  node.fontName = { family: loadedFamily, style: loadedStyle };
  if (data.fontSize !== undefined) node.fontSize = Number(data.fontSize);

  // Content
  const text = data.characters !== undefined ? String(data.characters)
    : data.text !== undefined ? String(data.text)
    : 'Text';
  node.characters = text;

  // Auto-resize before explicit sizing
  if (data.textAutoResize !== undefined) {
    try { node.textAutoResize = data.textAutoResize; } catch (e) {}
  } else {
    node.textAutoResize = 'WIDTH_AND_HEIGHT';
  }

  if (data.width !== undefined && data.height !== undefined) {
    try { node.resize(Number(data.width), Number(data.height)); } catch (e) {}
  }

  if (data.textAlignHorizontal) node.textAlignHorizontal = data.textAlignHorizontal;
  if (data.textAlignVertical) node.textAlignVertical = data.textAlignVertical;
  if (data.textDecoration) node.textDecoration = data.textDecoration;
  if (data.textCase) node.textCase = data.textCase;

  if (data.letterSpacing !== undefined) {
    try {
      node.letterSpacing = typeof data.letterSpacing === 'object'
        ? data.letterSpacing
        : { value: Number(data.letterSpacing), unit: 'PIXELS' };
    } catch (e) {}
  }

  if (data.lineHeight !== undefined) {
    try {
      if (data.lineHeight === 'AUTO' || (typeof data.lineHeight === 'object' && data.lineHeight.unit === 'AUTO')) {
        node.lineHeight = { unit: 'AUTO' };
      } else {
        node.lineHeight = typeof data.lineHeight === 'object'
          ? data.lineHeight
          : { value: Number(data.lineHeight), unit: 'PIXELS' };
      }
    } catch (e) {}
  }

  if (data.paragraphSpacing !== undefined) node.paragraphSpacing = Number(data.paragraphSpacing);
  if (data.paragraphIndent !== undefined) node.paragraphIndent = Number(data.paragraphIndent);

  applyBaseProps(node, data);
}

// ─── Fill / stroke parsers ─────────────────────────────────────────────────

function parseFills(fills) {
  if (!Array.isArray(fills)) return [];
  return fills.map(fill => {
    if (!fill) return null;
    const type = (fill.type || 'SOLID').toUpperCase();
    const base = {
      type,
      visible: fill.visible !== false,
      opacity: fill.opacity !== undefined ? Number(fill.opacity) : 1,
      blendMode: fill.blendMode || 'NORMAL'
    };

    if (type === 'SOLID') {
      const colorInput = fill.color || fill.hex || fill.value;
      return {
        type: base.type, visible: base.visible, opacity: base.opacity, blendMode: base.blendMode,
        color: parseColorToRgb(colorInput)
      };
    }

    if (type === 'GRADIENT_LINEAR' || type === 'GRADIENT_RADIAL' ||
        type === 'GRADIENT_ANGULAR' || type === 'GRADIENT_DIAMOND') {
      const stops = (fill.gradientStops || []).map(function(stop) {
        const c = parseColorToRgb(stop.color);
        const a = (stop.color && stop.color.a !== undefined) ? stop.color.a : 1;
        return { position: Number(stop.position) || 0, color: { r: c.r, g: c.g, b: c.b, a: a } };
      });
      return {
        type: base.type, visible: base.visible, opacity: base.opacity, blendMode: base.blendMode,
        gradientStops: stops.length >= 2 ? stops : [
          { position: 0, color: { r: 0, g: 0, b: 0, a: 1 } },
          { position: 1, color: { r: 1, g: 1, b: 1, a: 1 } }
        ],
        gradientTransform: fill.gradientTransform || [[1, 0, 0], [0, 1, 0]]
      };
    }

    return null; // IMAGE type needs a hash from Figma API
  }).filter(Boolean);
}

function parseColorToRgb(color) {
  if (!color) return { r: 0, g: 0, b: 0 };

  if (typeof color === 'string') {
    const hex = color.replace(/^#/, '');
    if (hex.length === 3) {
      return {
        r: parseInt(hex[0] + hex[0], 16) / 255,
        g: parseInt(hex[1] + hex[1], 16) / 255,
        b: parseInt(hex[2] + hex[2], 16) / 255
      };
    }
    if (hex.length === 6) {
      return {
        r: parseInt(hex.slice(0, 2), 16) / 255,
        g: parseInt(hex.slice(2, 4), 16) / 255,
        b: parseInt(hex.slice(4, 6), 16) / 255
      };
    }
    return { r: 0, g: 0, b: 0 };
  }

  if (typeof color === 'object') {
    let r = Number(color.r) || 0;
    let g = Number(color.g) || 0;
    let b = Number(color.b) || 0;
    // Auto-detect 0-255 range
    if (r > 1 || g > 1 || b > 1) { r /= 255; g /= 255; b /= 255; }
    return {
      r: Math.max(0, Math.min(1, r)),
      g: Math.max(0, Math.min(1, g)),
      b: Math.max(0, Math.min(1, b))
    };
  }

  return { r: 0, g: 0, b: 0 };
}

function parseEffects(effects) {
  if (!Array.isArray(effects)) return [];
  return effects.map(effect => {
    const type = (effect.type || 'DROP_SHADOW').toUpperCase();
    const base = { type, visible: effect.visible !== false };

    if (type === 'DROP_SHADOW' || type === 'INNER_SHADOW') {
      const c = parseColorToRgb(effect.color);
      const a = (effect.color && effect.color.a !== undefined) ? effect.color.a : 0.25;
      return {
        type: base.type,
        visible: base.visible,
        color: { r: c.r, g: c.g, b: c.b, a: a },
        offset: effect.offset || { x: 0, y: 4 },
        radius: effect.radius !== undefined ? Number(effect.radius) : 8,
        spread: effect.spread !== undefined ? Number(effect.spread) : 0,
        blendMode: effect.blendMode || 'NORMAL',
        showShadowBehindNode: effect.showShadowBehindNode || false
      };
    }

    if (type === 'LAYER_BLUR' || type === 'BACKGROUND_BLUR') {
      return { type: base.type, visible: base.visible, radius: effect.radius !== undefined ? Number(effect.radius) : 4 };
    }

    return base;
  }).filter(Boolean);
}
