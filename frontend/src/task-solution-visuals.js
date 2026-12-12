(() => {
  const svgNamespace = 'http://www.w3.org/2000/svg';
  const binaryCode = /^[01]{1,10}$/;
  const letter = /^\p{L}$/u;

  function parseFanoTree(text) {
    const [root, ...lines] = text.trim().split(/\r?\n/).map(line => line.trim());
    if (root !== 'корень' || !lines.length || lines.length > 126) return null;

    const nodes = new Map([['', { kind: 'junction' }]]);
    const letters = new Set();
    for (const line of lines) {
      const row = /^([01]{1,10})(?:\s+(свободная ветвь|(?:найденная )?буква \p{L}))?$/u.exec(line);
      if (!row || nodes.has(row[1])) return null;
      const [, code, description] = row;
      if (!description) nodes.set(code, { kind: 'junction' });
      else if (description === 'свободная ветвь') nodes.set(code, { kind: 'free' });
      else {
        const symbol = description.split(' ').at(-1);
        if (letters.has(symbol)) return null;
        letters.add(symbol);
        nodes.set(code, { kind: description.startsWith('найденная') ? 'found' : 'known', symbol });
      }
    }
    for (const [code, node] of nodes) {
      if (code && nodes.get(code.slice(0, -1))?.kind !== 'junction') return null;
      if (node.kind === 'junction' && !(nodes.has(code + '0') && nodes.has(code + '1'))) return null;
    }
    return nodes;
  }

  function buildFinalFanoTree(pre, initial, statement) {
    const added = new Map();
    const known = new Map([...initial].filter(([, node]) => node.kind === 'known'));
    const usedLetters = new Set([...known.values()].map(node => node.symbol));
    let choices;
    let answer;
    let answerParagraph;
    let table;
    for (let sibling = pre.nextElementSibling; sibling; sibling = sibling.nextElementSibling) {
      if (sibling.tagName === 'PRE') {
        if (parseFanoTree(sibling.textContent)) return null;
        break;
      }
      if (sibling.tagName === 'P' && sibling.textContent.trim().startsWith('Кратчайшие допустимые коды ')) {
        choices = [...sibling.querySelectorAll('code')].map(code => code.textContent.trim());
      }
      if (sibling.tagName === 'TABLE') {
        const headers = [...sibling.querySelectorAll('thead th')].map(th => th.textContent.trim());
        if (headers[0] === 'Буква' && headers[1] === 'Код') table = sibling;
      }
      if (sibling.querySelector('strong')?.textContent.trim() === 'Ответ') {
        answer = sibling.querySelector('code')?.textContent.trim();
        answerParagraph = sibling;
        break;
      }
    }
    const selectedCode = binaryCode.test(answer || '') && choices?.includes(answer);
    if (!selectedCode && (!table || table.tHead.rows[0].cells.length < 3)) return null;
    const tableCodes = new Map();
    for (const row of table?.querySelectorAll('tbody tr') || []) {
      const symbol = row.cells[0]?.textContent.trim();
      const code = row.cells[1]?.textContent.trim();
      if (!letter.test(symbol || '') || !binaryCode.test(code || '') || tableCodes.has(code)) return null;
      tableCodes.set(code, symbol);
      if (known.has(code)) {
        if (known.get(code).symbol !== symbol) return null;
      } else {
        if (usedLetters.has(symbol)) return null;
        usedLetters.add(symbol);
        added.set(code, { kind: 'found', symbol });
      }
    }
    if (selectedCode) {
      if (known.has(answer) || added.has(answer)) return null;
      const symbol = statement?.match(/кодовое слово для буквы\s+(\p{L})(?!\p{L})/u)?.[1];
      if (symbol && usedLetters.has(symbol)) return null;
      added.set(answer, { kind: 'found', symbol: symbol || '✓' });
    } else if ([...known.keys()].some(code => !tableCodes.has(code))) return null;

    if (!added.size || known.size + added.size > 48) return null;
    const words = new Map([...known, ...added]);
    const prefixes = new Set(['']);
    for (const code of words.keys()) {
      for (let length = 1; length < code.length; length += 1) {
        const prefix = code.slice(0, length);
        if (words.has(prefix)) return null;
        prefixes.add(prefix);
      }
    }
    const nodes = new Map();
    for (const code of prefixes) {
      nodes.set(code, { kind: 'junction' });
      for (const child of [code + '0', code + '1']) {
        if (!prefixes.has(child)) nodes.set(child, words.get(child) || { kind: 'free' });
      }
    }
    return { nodes, anchor: table || answerParagraph || pre };
  }

  function layoutFanoTree(nodes) {
    const positions = new Map();
    let nextLeaf = 44;
    let depth = 0;
    function place(code) {
      depth = Math.max(depth, code.length);
      const y = 44 + code.length * 74;
      let x;
      if (nodes.get(code).kind === 'junction') {
        x = (place(code + '0') + place(code + '1')) / 2;
      } else {
        x = nextLeaf;
        nextLeaf += 74;
      }
      positions.set(code, { x, y });
      return x;
    }
    place('');
    return { positions, width: nextLeaf + 44 - 74, height: 44 + depth * 74 + 56 };
  }

  function svgNode(parent, name, attributes, value) {
    const node = document.createElementNS(svgNamespace, name);
    for (const [key, attribute] of Object.entries(attributes)) node.setAttribute(key, attribute);
    if (value) node.textContent = value;
    parent.append(node);
    return node;
  }

  function drawFanoTree(nodes, layout, caption) {
    const figure = document.createElement('figure');
    figure.className = 'solution-tree';
    const heading = document.createElement('figcaption');
    heading.textContent = caption;
    figure.append(heading);

    const scroll = document.createElement('div');
    scroll.className = 'solution-visual-scroll';
    scroll.tabIndex = 0;
    scroll.setAttribute('role', 'group');
    scroll.setAttribute('aria-label', caption);
    figure.append(scroll);

    const { positions, width, height } = layout;
    const svg = svgNode(scroll, 'svg', {
      viewBox: `0 0 ${width} ${height}`, width, height, role: 'img', 'aria-label': caption,
    });
    svg.style.setProperty('--solution-tree-width', width + 'px');
    svg.style.setProperty('--solution-tree-min-width', Math.ceil(width * 0.82) + 'px');
    const leaves = [...nodes].filter(([, node]) => node.kind !== 'junction');
    svgNode(svg, 'desc', {}, leaves.map(([code, node]) => {
      if (node.kind === 'free') return `${code} — свободная ветвь`;
      if (node.symbol === '✓') return `${code} — выбранный код`;
      return `${code} — ${node.kind === 'found' ? 'найденная' : 'известная'} буква ${node.symbol}`;
    }).join('; '));

    for (const [code, node] of nodes) {
      if (!code) continue;
      const { x, y } = positions.get(code);
      const from = positions.get(code.slice(0, -1));
      const status = node.kind === 'free' ? ' is-free' : node.kind === 'found' ? ' is-found' : '';
      svgNode(svg, 'line', { x1: from.x, y1: from.y, x2: x, y2: y, class: 'solution-tree-link' + status });
      const middleX = (from.x + x) / 2;
      const middleY = (from.y + y) / 2;
      svgNode(svg, 'rect', { x: middleX - 10, y: middleY - 10, width: 20, height: 20, rx: 7, class: 'solution-tree-bit-bg' });
      svgNode(svg, 'text', { x: middleX, y: middleY, class: 'solution-tree-bit' + status }, code.at(-1));
    }

    for (const [code, node] of nodes) {
      const { x, y } = positions.get(code);
      const radius = node.kind === 'junction' ? 6 : node.kind === 'free' ? 10 : 18;
      const group = svgNode(svg, 'g', { class: 'solution-tree-node is-' + node.kind });
      svgNode(group, 'circle', { cx: x, cy: y, r: radius });
      if (node.symbol) svgNode(group, 'text', { x, y, class: 'solution-tree-letter' }, node.symbol);
      if (node.kind !== 'junction') {
        svgNode(group, 'text', { x, y: y + 32, class: 'solution-tree-code' }, code);
      }
    }
    svgNode(svg, 'text', { x: positions.get('').x, y: 22, class: 'solution-tree-root' }, 'Корень');

    const key = document.createElement('div');
    key.className = 'solution-tree-key';
    for (const [kind, label] of [['known', 'Известная буква'], ['free', 'Свободная ветвь'], ['found', 'Найденный код']]) {
      if (!leaves.some(([, node]) => node.kind === kind)) continue;
      const item = document.createElement('span');
      item.className = 'is-' + kind;
      item.textContent = label;
      key.append(item);
    }
    figure.append(key);
    return figure;
  }

  function styleSolutionTables(fragment) {
    for (const table of fragment.querySelectorAll('table')) {
      const wrapper = document.createElement('div');
      wrapper.className = 'solution-table solution-visual-scroll';
      wrapper.tabIndex = 0;
      wrapper.setAttribute('role', 'group');
      const heading = table.previousElementSibling;
      wrapper.setAttribute('aria-label', heading?.matches('h2,h3,h4,h5,h6') ? heading.textContent.trim() : 'Таблица решения');
      table.replaceWith(wrapper);
      wrapper.append(table);
      for (const th of table.querySelectorAll('thead th')) th.scope = 'col';
      for (const cell of table.querySelectorAll('td')) {
        if (/^-?\d+(?:[,.]\d+)?$/.test(cell.textContent.trim())) cell.classList.add('solution-table-number');
      }
      const rows = [...table.querySelectorAll('tbody tr')];
      const header = table.tHead?.rows[0];
      if (!header || !rows.length || table.querySelector('[colspan], [rowspan]')) continue;
      for (const [index, cell] of [...header.cells].entries()) {
        if (rows.every(row => row.cells[index]?.classList.contains('solution-table-number'))) {
          cell.classList.add('solution-table-number');
        }
      }
    }
  }

  // The caller supplies HTML cleaned by the site's existing sanitizer.
  window.formatTaskSolution = (safeHtml, statement, options) => {
    const allowFinal = options?.final !== false;
    const styleTables = options?.tables !== false;
    const template = document.createElement('template');
    template.innerHTML = safeHtml;
    const fragment = template.content;
    for (const pre of fragment.querySelectorAll('pre')) {
      const initial = parseFanoTree(pre.textContent);
      if (!initial) continue;
      const explicitlySolved = [...initial.values()].some(node => node.kind === 'found');
      const final = (explicitlySolved || !allowFinal) ? null : buildFinalFanoTree(pre, initial, statement);
      const finalLayout = final && layoutFanoTree(final.nodes);
      const initialLayout = layoutFanoTree(initial);
      const sharedLayout = finalLayout && [...initial.keys()].every(code => finalLayout.positions.has(code));
      if (final) final.anchor.after(drawFanoTree(final.nodes, finalLayout, 'Итоговое дерево'));
      const treeLayout = sharedLayout ? { ...finalLayout, height: initialLayout.height } : initialLayout;
      pre.replaceWith(drawFanoTree(
        initial, treeLayout,
        explicitlySolved ? 'Дерево кодов' : 'Дерево со свободными ветвями',
      ));
    }
    if (styleTables) styleSolutionTables(fragment);
    return template.innerHTML;
  };
})();
