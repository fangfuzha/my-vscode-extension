(function () {
  const vscode = acquireVsCodeApi();

  let strings = {};

  function post(type, payload) {
    vscode.postMessage(Object.assign({ type: type }, payload || {}));
  }

  function fields() {
    return document.querySelectorAll('[data-key]');
  }

  // 颜色字段：色卡只认十六进制，自定义文本可以写任意 CSS 颜色
  var HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

  function colorTexts() {
    return document.querySelectorAll('[data-color-text]');
  }

  function pickerFor(key) {
    return document.querySelector('[data-key="' + key + '"][type="color"]');
  }

  // 把设置值填进 HTML 里已经写好的表单控件
  function applyValues(values) {
    fields().forEach(function (element) {
      const value = values[element.dataset.key];
      if (value === undefined) {
        return;
      }
      if (element.type === 'checkbox') {
        element.checked = !!value;
      } else if (element.type === 'color') {
        // 非法十六进制（例如旧的颜色名）不写进色卡，改用该字段的默认色
        var fallback = element.dataset.default || '';
        if (HEX.test(String(value).trim())) {
          element.value = String(value).trim();
        } else if (HEX.test(fallback)) {
          element.value = fallback;
        }
      } else {
        element.value = value;
      }
      // 动态下拉的选项要等 API 返回才存在，
      // 此时写入 value 会被浏览器丢弃，先存起来等填充时再写回。
      if (element.dataset.dynamic === 'licenses') {
        element.dataset.pendingValue = String(value);
      }
    });

    colorTexts().forEach(function (element) {
      var value = values[element.dataset.colorText];
      if (value !== undefined) {
        element.value = value;
      }
    });
  }

  // 从 HTML 里已经写好的表单控件收集设置值
  function collect() {
    const result = {};
    fields().forEach(function (element) {
      if (element.type === 'checkbox') {
        result[element.dataset.key] = element.checked;
        return;
      }
      // 动态下拉在列表到达前没有选项，此时以记住的值为准，避免保存时清空
      if (element.dataset.dynamic === 'licenses' && element.dataset.pendingValue !== undefined) {
        result[element.dataset.key] = element.dataset.pendingValue;
        return;
      }
      result[element.dataset.key] = element.value;
    });

    // 文本框里有值时以文本为准，色卡只作为可视化与快速选择
    colorTexts().forEach(function (element) {
      var key = element.dataset.colorText;
      var value = element.value.trim();
      if (value) {
        result[key] = value;
      }
    });

    return result;
  }

  function setStatus(name, text) {
    const target = document.querySelector('[data-status="' + name + '"]');
    if (target) {
      target.textContent = text;
    }
  }

  // 登录与登出互斥：按登录态只显示其中一个按钮
  function applyAuthState(signedIn) {
    document.querySelectorAll('[data-auth-show]').forEach(function (element) {
      const wanted = element.dataset.authShow === 'signedIn';
      element.hidden = wanted !== signedIn;
    });
  }

  function setContext7Status(configured) {
    setStatus('context7', configured ? strings.context7Configured : strings.context7NotConfigured);
  }

  // DeepWiki 实际生效的端点（可能已回退到公开端点）
  function applyDeepWikiStatus(status) {
    if (status) {
      setStatus('deepwiki', status.text || '');
    }
  }

  function showSection(name) {
    document.querySelectorAll('[data-section]').forEach(function (section) {
      section.classList.toggle('active', section.dataset.section === name);
    });
    document.querySelectorAll('[data-nav]').forEach(function (link) {
      link.classList.toggle('active', link.dataset.nav === name);
    });
  }

  // 许可证列表来自 API，属于数据填充，不改变页面结构
  function fillLicenses(items) {
    const select = document.querySelector('select[data-dynamic="licenses"]');
    if (!select) {
      return;
    }
    // 下拉项在列表到达前还不存在，applyValues 写入的值会被浏览器丢弃，
    // 所以用 pendingValue 记住它，填充后再写回。
    const current = select.dataset.pendingValue !== undefined
      ? select.dataset.pendingValue
      : select.value;
    select.innerHTML = '';
    const empty = document.createElement('option');
    empty.value = '';
    empty.textContent = strings.noLicense || '';
    select.appendChild(empty);
    items.forEach(function (item) {
      const option = document.createElement('option');
      option.value = item.key;
      option.textContent = item.spdxId + ' - ' + item.name;
      select.appendChild(option);
    });
    select.value = current;
    select.dataset.pendingValue = current;
    select.disabled = false;
  }

  // 自动拉取期间下拉框显示加载中
  function showLicensesLoading() {
    var select = document.querySelector('select[data-dynamic="licenses"]');
    if (!select) {
      return;
    }
    select.innerHTML = '';
    var option = document.createElement('option');
    option.value = '';
    option.textContent = strings.loading || '';
    select.appendChild(option);
    select.disabled = true;
  }

  // 手动改选默认许可证时同步记住的值
  document.querySelectorAll('select[data-dynamic="licenses"]').forEach(function (select) {
    select.addEventListener('change', function () {
      select.dataset.pendingValue = select.value;
    });
  });

  colorTexts().forEach(function (element) {
    element.addEventListener('input', function () {
      var picker = pickerFor(element.dataset.colorText);
      if (picker && HEX.test(element.value.trim())) {
        picker.value = element.value.trim();
      }
    });
  });

  document.querySelectorAll('input[type="color"][data-key]').forEach(function (picker) {
    picker.addEventListener('change', function () {
      var text = document.querySelector(
        '[data-color-text="' + picker.dataset.key + '"]'
      );
      if (text) {
        text.value = picker.value;
      }
    });
  });

  // ---------------------------------------------------------------
  // 技能列表：结构在 HTML 的 <template> 里，这里只克隆并填值
  // ---------------------------------------------------------------

  function renderSkills(payload) {
    const list = document.getElementById('skill-list');
    const empty = document.getElementById('skill-list-empty');
    const template = document.getElementById('skill-item-template');
    if (!list || !empty || !template) {
      return;
    }

    const items = (payload && payload.items) || [];
    list.innerHTML = '';
    empty.textContent = items.length ? '' : (payload && payload.emptyText) || '';

    items.forEach(function (item) {
      const node = template.content.firstElementChild.cloneNode(true);
      const slot = function (name) {
        return node.querySelector('[data-slot="' + name + '"]');
      };

      slot('name').textContent = item.name || '';
      slot('source').textContent = item.source || '';
      slot('status').textContent = item.statusText || '';
      slot('auto-label').textContent = item.autoUpdateLabel || '';

      const auto = slot('auto');
      auto.checked = Boolean(item.autoUpdate);
      auto.addEventListener('change', function () {
        post('skillAction', { action: 'autoUpdate', id: item.id, value: auto.checked });
      });

      const update = slot('update');
      update.textContent = item.updateLabel || '';
      update.addEventListener('click', function () {
        post('skillAction', { action: 'update', id: item.id });
      });

      const remove = slot('remove');
      remove.textContent = item.removeLabel || '';
      remove.addEventListener('click', function () {
        post('skillAction', { action: 'remove', id: item.id });
      });

      list.appendChild(node);
    });
  }

  function fieldValue(id) {
    const input = document.getElementById(id);
    return input ? input.value.trim() : '';
  }

  document.querySelectorAll('[data-skill-action]').forEach(function (button) {
    button.addEventListener('click', function () {
      const action = button.dataset.skillAction;
      if (action === 'import') {
        post('skillAction', {
          action: 'import',
          url: fieldValue('skills.source'),
          subdir: fieldValue('skills.subdir'),
          branch: fieldValue('skills.branch')
        });
      } else if (action === 'check') {
        post('skillAction', { action: 'check' });
      }
    });
  });

  // ---------------------------------------------------------------
  // 搜索：按字段标题过滤当前分区的行，同时收敛侧栏里不相关的分区
  // ---------------------------------------------------------------

  function rowMatches(row, query) {
    return row.textContent.toLowerCase().indexOf(query) !== -1;
  }

  function applySearch(rawQuery) {
    const query = (rawQuery || '').trim().toLowerCase();
    let hits = 0;
    let firstHit = '';

    document.querySelectorAll('[data-section]').forEach(function (section) {
      const name = section.dataset.section;
      let sectionHits = 0;

      section.querySelectorAll('[data-field]').forEach(function (row) {
        const match = !query || rowMatches(row, query);
        row.classList.toggle('hidden', !match);
        if (match) {
          sectionHits += 1;
        }
      });

      // 分组里一个字段都没命中时，整组一起藏掉。
      // 一个分组由「小标题 + group-body」组成，两者挨着，所以从 body 往回找标题。
      section.querySelectorAll('.group-body').forEach(function (body) {
        const visible = body.querySelectorAll('[data-field]:not(.hidden)').length > 0;
        body.classList.toggle('hidden', !visible);
        const title = body.previousElementSibling;
        if (title && title.tagName === 'H3') {
          title.classList.toggle('hidden', !visible);
        }
      });

      const link = document.querySelector('[data-nav="' + name + '"]');
      if (link) {
        link.classList.toggle('hidden', sectionHits === 0);
      }

      // 搜索时，一个字段都没命中的分区整块收起
      section.classList.toggle('hidden', !!query && sectionHits === 0);

      if (sectionHits > 0) {
        hits += 1;
        if (!firstHit) {
          firstHit = name;
        }
      }
    });

    // 侧栏分组里一个分区都没命中时，整组藏掉
    document.querySelectorAll('[data-nav-group]').forEach(function (group) {
      const visible = group.querySelectorAll('[data-nav]:not(.hidden)').length > 0;
      group.classList.toggle('hidden', !visible);
    });

    const empty = document.querySelector('[data-empty]');
    if (empty) {
      empty.classList.toggle('hidden', !(query && hits === 0));
    }

    // 当前分区没有命中时，自动跳到第一个命中的分区
    if (query && firstHit) {
      const active = document.querySelector('[data-section].active');
      if (!active || active.dataset.section !== firstHit) {
        showSection(firstHit);
      }
    }
  }

  const searchInput = document.querySelector('[data-nav-search]');
  if (searchInput) {
    searchInput.addEventListener('input', function () {
      applySearch(searchInput.value);
    });
    searchInput.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        searchInput.value = '';
        applySearch('');
      }
    });
  }

  document.getElementById('save').addEventListener('click', function () {
    post('save', { values: collect() });
  });

  document.getElementById('reset').addEventListener('click', function () {
    post('reset');
  });

  document.querySelectorAll('button[data-action]').forEach(function (button) {
    button.addEventListener('click', function () {
      post('action', { action: button.dataset.action });
    });
  });

  document.querySelectorAll('[data-nav]').forEach(function (link) {
    link.addEventListener('click', function (event) {
      event.preventDefault();
      showSection(link.dataset.nav);
      window.history.replaceState(null, '', '#' + link.dataset.nav);
    });
  });

  if (window.location.hash) {
    showSection(window.location.hash.slice(1));
  }

  window.addEventListener('message', function (event) {
    const message = event.data;

    if (message.type === 'init') {
      strings = message.strings || {};
      applyValues(message.values || {});
      setContext7Status(!!message.context7Configured);
      applyDeepWikiStatus(message.deepWiki);
      renderSkills(message.skills);
      applyAuthState(!!message.signedIn);
      if (message.authText) {
        setStatus('auth', message.authText);
      }
      // 列表由扩展侧自动拉取，此处先显示加载中
      showLicensesLoading();
    } else if (message.type === 'licenses') {
      fillLicenses(message.items || []);
    } else if (message.type === 'saved') {
      applyValues(message.values || {});
      if (message.context7Configured !== undefined) {
        setContext7Status(!!message.context7Configured);
      }
      applyDeepWikiStatus(message.deepWiki);
      renderSkills(message.skills);
      document.getElementById('message').textContent = message.reset ? strings.resetDone : strings.saved;
    } else if (message.type === 'auth') {
      applyAuthState(!!message.signedIn);
      setStatus('auth', message.text || strings.signedOut || '');
    } else if (message.type === 'skills') {
      renderSkills(message.skills);
    } else if (message.type === 'error') {
      document.getElementById('message').textContent = message.message;
      var select = document.querySelector('select[data-dynamic="licenses"]');
      if (select) {
        select.disabled = false;
        // 拉取失败时把占位项换成「未选择许可证」，并保留原有选择
        var option = select.querySelector('option');
        if (option && option.value === '') {
          option.textContent = strings.noLicense || '';
        }
      }
    }
  });

  post('ready');
})();
