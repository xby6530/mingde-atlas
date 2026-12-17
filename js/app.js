/* =====================================================================
 * 明德启善 · 全国人才与赋能网络可视化大屏 —— 核心交互与渲染引擎
 * ===================================================================== */

(function () {
  "use strict";

  const STORAGE_KEY = "mingde_qishan_dashboard_config_v1";

  // 省份简称 -> GeoJSON 完整名称映射（便于点击省份板块自动定位节点）
  const PROVINCE_SHORT_MAP = {
    "北京": "北京市",
    "天津": "天津市",
    "上海": "上海市",
    "重庆": "重庆市",
    "山东": "山东省",
    "江苏": "江苏省",
    "浙江": "浙江省",
    "湖北": "湖北省",
    "陕西": "陕西省",
    "四川": "四川省",
    "广东": "广东省",
    "河北": "河北省",
    "河南": "河南省",
    "湖南": "湖南省",
    "安徽": "安徽省",
    "福建": "福建省",
    "辽宁": "辽宁省",
    "吉林": "吉林省",
    "黑龙江": "黑龙江省"
  };

  let appConfig = loadConfig();
  let state = {
    activeTab: "talent-map",
    selectedNodeId: null,
    activeYear: "thisYear",
    activeModuleId: "baoyan",
    activeProductCatId: "full",
    recruitMapMode: "jjl", // 'jjl' | 'sd'
    uniFilterRegion: "all", // 'all' | 'shandong' | 'beijing' | 'tianjin'
    uniFilterSdCity: "all",
    editorNodeId: null,
    mobileOrientationMode: "auto", // 'auto' (手机竖屏自动横屏) | 'portrait' (手动竖屏)
    isRotated: false,
    isPortraitMobile: false,
    baseScale: 1,
    userZoom: 1,
    panX: 0,
    panY: 0
  };

  const charts = {
    chinaMap: null,
    leftTrend: null,
    structureDonut: null,
    rightEmpower: null,
    rightMonthly: null,
    recruitChinaMini: null,
    recruitJjlZoom: null,
    recruitSdChart: null
  };

  // ==================== 工具函数 ====================
  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function loadConfig() {
    const base = deepClone(window.DASHBOARD_DEFAULT_CONFIG);
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && Array.isArray(parsed.nodes) && parsed.nodes.length > 0) {
          return Object.assign(base, parsed);
        }
      }
    } catch (e) {
      console.warn("读取本地自定义配置失败，已回退默认配置", e);
    }
    return base;
  }

  function saveConfigToLocal() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(appConfig));
    } catch (e) {
      console.warn("本地缓存保存失败", e);
    }
  }

  function showToast(msg) {
    const el = document.getElementById("hudToast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  function formatNumber(n) {
    return Number(n || 0).toLocaleString("zh-CN");
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ==================== 1920×1080 大屏等比缩放、手机自动横屏与手势缩放 ====================
  function getViewportSize() {
    const vw = window.visualViewport ? window.visualViewport.width : window.innerWidth;
    const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
    return { vw, vh };
  }

  function detectPortraitMobile(vw, vh) {
    const isTouchOrMobile =
      window.matchMedia("(pointer: coarse)").matches ||
      /MicroMessenger|Android|iPhone|iPod|Mobile/i.test(navigator.userAgent);
    return (isTouchOrMobile && vw < vh && vw <= 900) || (vw < vh && vw <= 540);
  }

  function clampPan(vw, vh) {
    if (state.userZoom <= 1.01) {
      state.userZoom = 1;
      state.panX = 0;
      state.panY = 0;
      return;
    }
    const effScale = state.baseScale * state.userZoom;
    const visW = (state.isRotated ? 1080 : 1920) * effScale;
    const visH = (state.isRotated ? 1920 : 1080) * effScale;
    const maxPanX = Math.max(0, (visW - vw) / 2 + 16);
    const maxPanY = Math.max(0, (visH - vh) / 2 + 16);
    state.panX = Math.min(maxPanX, Math.max(-maxPanX, state.panX));
    state.panY = Math.min(maxPanY, Math.max(-maxPanY, state.panY));
  }

  function updateMobileControlsUI() {
    const controls = document.getElementById("mobileControls");
    const zoomBtn = document.getElementById("btnMobileZoom");
    const rotateBtn = document.getElementById("btnMobileRotate");
    const divider = document.getElementById("mobileControlsDivider");
    if (!controls || !zoomBtn || !rotateBtn || !divider) return;

    const showControls = state.isPortraitMobile || state.userZoom > 1.01;
    controls.classList.toggle("visible", showControls);

    if (state.userZoom > 1.05) {
      zoomBtn.textContent = `${state.userZoom.toFixed(1)}x 还原`;
      zoomBtn.classList.add("active");
    } else {
      zoomBtn.textContent = "放大";
      zoomBtn.classList.remove("active");
    }

    rotateBtn.style.display = state.isPortraitMobile ? "" : "none";
    divider.style.display = state.isPortraitMobile ? "" : "none";
    rotateBtn.textContent = state.isRotated ? "竖屏" : "切换横屏";
    rotateBtn.classList.toggle("highlight", state.isPortraitMobile && !state.isRotated);
  }

  function applyStageTransform() {
    const root = document.getElementById("screenRoot");
    if (!root) return;
    const effScale = state.baseScale * state.userZoom;
    root.style.setProperty("--screen-scale", String(effScale));
    root.style.setProperty("--screen-rotate", state.isRotated ? "90deg" : "0deg");
    root.style.setProperty("--pan-x", `${state.panX.toFixed(1)}px`);
    root.style.setProperty("--pan-y", `${state.panY.toFixed(1)}px`);
    document.body.classList.toggle("is-mobile-rotated", state.isRotated);
    document.body.classList.toggle("is-mobile-zoomed", state.userZoom > 1.01);
    updateMobileControlsUI();
  }

  function updateScreenScale() {
    const root = document.getElementById("screenRoot");
    if (!root) return;
    const { vw, vh } = getViewportSize();
    const isPortraitMobile = detectPortraitMobile(vw, vh);
    const shouldRotate = isPortraitMobile ? state.mobileOrientationMode !== "portrait" : false;

    if (shouldRotate !== state.isRotated) {
      state.userZoom = 1;
      state.panX = 0;
      state.panY = 0;
    }

    state.isPortraitMobile = isPortraitMobile;
    state.isRotated = shouldRotate;
    state.baseScale = shouldRotate
      ? Math.min(vh / 1920, vw / 1080) * 0.992
      : Math.min(vw / 1920, vh / 1080);

    clampPan(vw, vh);
    applyStageTransform();
  }

  function initMobileGestureControls() {
    const root = document.getElementById("screenRoot");
    const zoomBtn = document.getElementById("btnMobileZoom");
    const rotateBtn = document.getElementById("btnMobileRotate");
    if (!root || !zoomBtn || !rotateBtn) return;

    zoomBtn.addEventListener("click", () => {
      const { vw, vh } = getViewportSize();
      if (state.userZoom > 1.05) {
        state.userZoom = 1;
        state.panX = 0;
        state.panY = 0;
      } else {
        state.userZoom = 1.65;
        state.panX = 0;
        state.panY = 0;
      }
      clampPan(vw, vh);
      applyStageTransform();
    });

    rotateBtn.addEventListener("click", () => {
      state.mobileOrientationMode = state.isRotated ? "portrait" : "auto";
      state.userZoom = 1;
      state.panX = 0;
      state.panY = 0;
      handleViewportChange();
      showToast(state.isRotated ? "已切换为横屏全屏模式" : "已切换为竖屏模式");
    });

    const gesture = {
      mode: "none",
      startDist: 0,
      startZoom: 1,
      startPanX: 0,
      startPanY: 0,
      startMidX: 0,
      startMidY: 0,
      startX: 0,
      startY: 0,
      moved: false,
      hadPinch: false,
      lastTapTime: 0,
      lastTapX: 0,
      lastTapY: 0
    };

    function isInteractiveForDoubleTap(target) {
      return Boolean(
        target.closest(
          "button, input, textarea, select, a, .en-item, .uni-card, tr, .tab-btn, .quick-city-btn, .module-card, .disc-card, .prod-tab, .detail-panel, .modal-backdrop"
        )
      );
    }

    root.addEventListener(
      "touchstart",
      (e) => {
        const modalOpen = document.getElementById("editorModal")?.classList.contains("open");
        if (modalOpen || e.target.closest("#mobileControls")) return;

        if (e.touches.length === 2) {
          const { vw, vh } = getViewportSize();
          const t0 = e.touches[0];
          const t1 = e.touches[1];
          gesture.mode = "pinch";
          gesture.hadPinch = true;
          gesture.moved = true;
          gesture.startDist = Math.max(1, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
          gesture.startZoom = state.userZoom;
          gesture.startPanX = state.panX;
          gesture.startPanY = state.panY;
          gesture.startMidX = (t0.clientX + t1.clientX) / 2 - vw / 2;
          gesture.startMidY = (t0.clientY + t1.clientY) / 2 - vh / 2;
        } else if (e.touches.length === 1) {
          const t = e.touches[0];
          gesture.mode = state.userZoom > 1.02 ? "pan" : "tap";
          gesture.moved = false;
          gesture.hadPinch = false;
          gesture.startX = t.clientX;
          gesture.startY = t.clientY;
          gesture.startPanX = state.panX;
          gesture.startPanY = state.panY;
        }
      },
      { passive: true }
    );

    root.addEventListener(
      "touchmove",
      (e) => {
        if (gesture.mode === "pinch" && e.touches.length === 2) {
          e.preventDefault();
          const { vw, vh } = getViewportSize();
          const t0 = e.touches[0];
          const t1 = e.touches[1];
          const dist = Math.max(1, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
          const newZoom = Math.min(2.8, Math.max(1, gesture.startZoom * (dist / gesture.startDist)));
          const ratio = newZoom / gesture.startZoom;
          const curMidX = (t0.clientX + t1.clientX) / 2 - vw / 2;
          const curMidY = (t0.clientY + t1.clientY) / 2 - vh / 2;
          state.userZoom = newZoom;
          state.panX = curMidX - (gesture.startMidX - gesture.startPanX) * ratio;
          state.panY = curMidY - (gesture.startMidY - gesture.startPanY) * ratio;
          clampPan(vw, vh);
          applyStageTransform();
        } else if (gesture.mode === "pan" && e.touches.length === 1 && state.userZoom > 1.02) {
          const t = e.touches[0];
          const dx = t.clientX - gesture.startX;
          const dy = t.clientY - gesture.startY;
          if (Math.hypot(dx, dy) > 6) {
            gesture.moved = true;
          }
          if (gesture.moved) {
            e.preventDefault();
            const { vw, vh } = getViewportSize();
            state.panX = gesture.startPanX + dx;
            state.panY = gesture.startPanY + dy;
            clampPan(vw, vh);
            applyStageTransform();
          }
        }
      },
      { passive: false }
    );

    root.addEventListener(
      "touchend",
      (e) => {
        if (e.touches.length === 0) {
          if (
            !gesture.hadPinch &&
            !gesture.moved &&
            e.changedTouches.length === 1 &&
            (state.isPortraitMobile || state.userZoom > 1.01) &&
            !isInteractiveForDoubleTap(e.target)
          ) {
            const t = e.changedTouches[0];
            const now = Date.now();
            const dist = Math.hypot(t.clientX - gesture.lastTapX, t.clientY - gesture.lastTapY);
            if (now - gesture.lastTapTime < 280 && dist < 28) {
              const { vw, vh } = getViewportSize();
              if (state.userZoom > 1.05) {
                state.userZoom = 1;
                state.panX = 0;
                state.panY = 0;
              } else {
                const tapOffsetX = t.clientX - vw / 2;
                const tapOffsetY = t.clientY - vh / 2;
                const targetZoom = 1.75;
                state.userZoom = targetZoom;
                state.panX = -tapOffsetX * (targetZoom - 1);
                state.panY = -tapOffsetY * (targetZoom - 1);
              }
              clampPan(vw, vh);
              applyStageTransform();
              gesture.lastTapTime = 0;
            } else {
              gesture.lastTapTime = now;
              gesture.lastTapX = t.clientX;
              gesture.lastTapY = t.clientY;
            }
          }
          gesture.mode = "none";
          gesture.hadPinch = false;
        }
      },
      { passive: true }
    );
  }

  function initEChart(dom) {
    const dpr = Math.max(window.devicePixelRatio || 1, 2);
    return echarts.init(dom, null, { devicePixelRatio: dpr });
  }

  function resizeActiveCharts() {
    if (state.activeTab === "talent-map") {
      resizeTab1Charts();
    } else {
      resizeEcoCharts();
    }
  }

  let viewportTimer = null;
  function handleViewportChange() {
    updateScreenScale();
    resizeActiveCharts();
    clearTimeout(viewportTimer);
    viewportTimer = setTimeout(() => {
      updateScreenScale();
      resizeActiveCharts();
    }, 220);
  }

  // ==================== 时钟与全屏 ====================
  function initClock() {
    const weekDays = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
    function tick() {
      const now = new Date();
      const pad = (v) => String(v).padStart(2, "0");
      document.getElementById("clockTime").textContent =
        `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
      document.getElementById("clockDate").textContent =
        `${now.getFullYear()}年${pad(now.getMonth() + 1)}月${pad(now.getDate())}日 ${weekDays[now.getDay()]}`;
    }
    tick();
    setInterval(tick, 1000);
  }

  function initHeaderControls() {
    // Tab 切换
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        switchTab(btn.dataset.tab);
      });
    });

    // 全屏切换
    document.getElementById("btnFullscreen").addEventListener("click", () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    });

    // 数据管理入口
    document.getElementById("btnOpenEditor").addEventListener("click", () => {
      openEditorModal(state.selectedNodeId || appConfig.nodes[0]?.id);
    });
  }

  function switchTab(tabId) {
    state.activeTab = tabId;
    document.querySelectorAll(".tab-btn").forEach((b) => {
      const isActive = b.dataset.tab === tabId;
      b.classList.toggle("active", isActive);
      b.setAttribute("aria-selected", String(isActive));
    });
    document.querySelectorAll(".tab-view").forEach((v) => {
      v.classList.toggle("active", v.id === `view-${tabId}`);
    });

    // 切换后延迟一帧重绘/缩放 ECharts 避免隐藏容器尺寸为 0
    requestAnimationFrame(() => {
      updateScreenScale();
      if (tabId === "talent-map") {
        resizeTab1Charts();
      } else {
        if (!charts.recruitChinaMini) {
          initRecruitMapChart();
        }
        renderRecruitMap();
        resizeEcoCharts();
      }
    });
  }

  function resizeTab1Charts() {
    charts.chinaMap?.resize();
    charts.leftTrend?.resize();
    charts.structureDonut?.resize();
    charts.rightEmpower?.resize();
    charts.rightMonthly?.resize();
  }

  function resizeEcoCharts() {
    charts.recruitChinaMini?.resize();
    charts.recruitJjlZoom?.resize();
    charts.recruitSdChart?.resize();
  }

  // ==================== 品牌与统计聚合 ====================
  function computeTotals() {
    let phd = 0;
    let master = 0;
    let teacher = 0;
    let student = 0;
    appConfig.nodes.forEach((n) => {
      phd += Number(n.phdCount || 0);
      master += Number(n.masterCount || 0);
      teacher += Number(n.teacherCount || 0);
      student += Number(n.studentCount || 0);
    });
    const rec = appConfig.recruitmentGroups;
    const totalUniversities =
      (rec?.shandong?.count || 0) + (rec?.beijing?.count || 0) + (rec?.tianjin?.count || 0);

    return {
      phd,
      master,
      teacher,
      student,
      mentorsTotal: phd + master + teacher,
      nodeCount: appConfig.nodes.length,
      totalUniversities
    };
  }

  function renderBrandAndSummary() {
    document.getElementById("brandName").textContent = appConfig.brand.name;
    document.getElementById("mainTitle").textContent = appConfig.brand.title;
    document.getElementById("regionBadge").textContent = appConfig.brand.regionNote;

    const totals = computeTotals();
    document.getElementById("ovPhd").textContent = formatNumber(totals.phd);
    document.getElementById("ovMaster").textContent = formatNumber(totals.master);
    document.getElementById("ovTeacher").textContent = formatNumber(totals.teacher);
    document.getElementById("ovStudent").textContent = formatNumber(totals.student);

    document.getElementById("kpiUniversities").textContent = formatNumber(totals.totalUniversities);
    document.getElementById("kpiMentors").textContent = formatNumber(totals.mentorsTotal);
    document.getElementById("kpiStudents").textContent = formatNumber(totals.student);
    document.getElementById("kpiNodes").textContent = formatNumber(totals.nodeCount);
  }

  // ==================== TAB 1：排行表、地域表与快捷定位 ====================
  function renderNodeLists() {
    const sorted = [...appConfig.nodes].sort((a, b) => (b.studentCount || 0) - (a.studentCount || 0));

    // 快捷定位按钮
    const pillsWrap = document.getElementById("quickCityPills");
    pillsWrap.innerHTML = sorted
      .map((n) => {
        const cls = [
          "quick-pill",
          n.level === "core" ? "core" : "",
          state.selectedNodeId === n.id ? "active" : ""
        ]
          .filter(Boolean)
          .join(" ");
        return `<button class="${cls}" data-node-id="${escapeHtml(n.id)}">${escapeHtml(n.name)}</button>`;
      })
      .join("");

    pillsWrap.querySelectorAll(".quick-pill").forEach((btn) => {
      btn.addEventListener("click", () => selectNode(btn.dataset.nodeId, true));
    });

    // 左侧：核心节点资源排行表
    const rankTbody = document.querySelector("#nodeRankTable tbody");
    rankTbody.innerHTML = sorted
      .map((n, idx) => {
        const isActive = state.selectedNodeId === n.id;
        return `
          <tr class="${isActive ? "active" : ""}" data-node-id="${escapeHtml(n.id)}">
            <td><span class="rank-num"><span class="rank-arrow"></span>${idx + 1}</span></td>
            <td><span class="node-dot-inline ${n.level === "core" ? "core" : "hub"}"></span>${escapeHtml(n.name)}</td>
            <td><span class="gold">${n.phdCount}</span> / <span class="cyan">${n.masterCount}</span></td>
            <td><strong>${formatNumber(n.studentCount)}</strong></td>
          </tr>`;
      })
      .join("");

    rankTbody.querySelectorAll("tr").forEach((tr) => {
      tr.addEventListener("click", () => selectNode(tr.dataset.nodeId, true));
    });

    // 中央底部：重点地域资源分布表
    const distTbody = document.querySelector("#regionDistTable tbody");
    distTbody.innerHTML = sorted
      .map((n, idx) => {
        const isActive = state.selectedNodeId === n.id;
        return `
          <tr class="${isActive ? "active" : ""}" data-node-id="${escapeHtml(n.id)}">
            <td><span class="rank-num"><span class="rank-arrow"></span>${idx + 1}</span></td>
            <td><span class="node-dot-inline ${n.level === "core" ? "core" : "hub"}"></span>${escapeHtml(n.name)}</td>
            <td class="gold">${n.phdCount} 人</td>
            <td class="cyan">${n.masterCount} 人</td>
            <td class="blue">${n.teacherCount} 人</td>
            <td class="mint"><strong>${formatNumber(n.studentCount)} 人</strong></td>
            <td style="color:#8db3df">${escapeHtml(n.highlightTag || "")}</td>
          </tr>`;
      })
      .join("");

    distTbody.querySelectorAll("tr").forEach((tr) => {
      tr.addEventListener("click", () => selectNode(tr.dataset.nodeId, true));
    });
  }

  // ==================== TAB 1：节点详情玻璃卡片 ====================
  function selectNode(nodeId, openCard) {
    const node = appConfig.nodes.find((n) => n.id === nodeId);
    if (!node) return;

    state.selectedNodeId = node.id;
    renderNodeLists();
    renderChinaMap();

    if (openCard) {
      populateDetailCard(node);
      const card = document.getElementById("nodeDetailCard");
      card.classList.add("open");
      card.setAttribute("aria-hidden", "false");
    }
  }

  function closeDetailCard() {
    const card = document.getElementById("nodeDetailCard");
    card.classList.remove("open");
    card.setAttribute("aria-hidden", "true");
    state.selectedNodeId = null;
    renderNodeLists();
    renderChinaMap();
  }

  function populateDetailCard(node) {
    document.getElementById("detailTitle").textContent = node.cityLabel || `${node.name} · 赋能中心`;
    document.getElementById("detailBadge").textContent =
      node.highlightTag || (node.level === "core" ? "京津鲁核心节点" : "全国学术协作点");
    document.getElementById("detailSummary").textContent = node.summary || "";

    document.getElementById("dmPhd").textContent = formatNumber(node.phdCount);
    document.getElementById("dmMaster").textContent = formatNumber(node.masterCount);
    document.getElementById("dmTeacher").textContent = formatNumber(node.teacherCount);
    document.getElementById("dmStudent").textContent = formatNumber(node.studentCount);

    const unis = Array.isArray(node.universities) ? node.universities : [];
    document.getElementById("detailUniCount").textContent = `${unis.length} 项 / 所`;
    document.getElementById("detailUniList").innerHTML = unis
      .map((u) => {
        const isFeatured = u.includes("齐鲁工业大学");
        return `<span class="uni-chip ${isFeatured ? "featured" : ""}">${escapeHtml(u)}</span>`;
      })
      .join("");

    const advs = Array.isArray(node.advantages) ? node.advantages : [];
    document.getElementById("detailAdvList").innerHTML = advs
      .map(
        (a) => `
        <div class="adv-item">
          <div class="adv-title">✦ ${escapeHtml(a.title)}</div>
          <div class="adv-desc">${escapeHtml(a.desc)}</div>
        </div>`
      )
      .join("");
  }

  function initDetailCardControls() {
    document.getElementById("btnCloseDetail").addEventListener("click", closeDetailCard);
    document.getElementById("btnEditCurrentNode").addEventListener("click", () => {
      openEditorModal(state.selectedNodeId || appConfig.nodes[0]?.id);
    });
    document.getElementById("btnJumpToEco").addEventListener("click", () => {
      switchTab("eco-platform");
    });
  }

  // ==================== TAB 1：ECharts 3D 质感中国地图 ====================
  function initChinaMapChart() {
    const dom = document.getElementById("chinaMapChart");
    charts.chinaMap = initEChart(dom);

    charts.chinaMap.on("click", (params) => {
      // 点击散点节点
      if (params.data && params.data.nodeId) {
        selectNode(params.data.nodeId, true);
        return;
      }
      // 点击省份板块 -> 匹配对应省市节点
      if (params.name) {
        const matched = appConfig.nodes.find(
          (n) => n.province === params.name || n.name === params.name || PROVINCE_SHORT_MAP[n.name] === params.name
        );
        if (matched) {
          selectNode(matched.id, true);
        }
      }
    });

    renderChinaMap();
  }

  function renderChinaMap() {
    if (!charts.chinaMap) return;

    const coreOrigin =
      appConfig.nodes.find((n) => n.id === "shandong")?.coords || [117.12, 36.65];

    // 省份高亮样式（京津鲁暖金-青蓝高亮 + 选中省份高亮）
    const regions = appConfig.nodes.map((n) => {
      const isSelected = n.id === state.selectedNodeId;
      const isCore = n.level === "core";
      return {
        name: n.province,
        itemStyle: {
          areaColor: isSelected
            ? {
                type: "linear",
                x: 0,
                y: 0,
                x2: 1,
                y2: 1,
                colorStops: [
                  { offset: 0, color: "#2894ff" },
                  { offset: 1, color: "#00c8ff" }
                ]
              }
            : isCore
            ? {
                type: "linear",
                x: 0,
                y: 0,
                x2: 1,
                y2: 1,
                colorStops: [
                  { offset: 0, color: "rgba(255, 198, 72, 0.44)" },
                  { offset: 1, color: "rgba(24, 118, 242, 0.65)" }
                ]
              }
            : "rgba(18, 70, 146, 0.72)",
          borderColor: isSelected ? "#ffffff" : isCore ? "#ffd36e" : "#44c2ff",
          borderWidth: isSelected ? 2 : isCore ? 1.5 : 1
        }
      };
    });

    // 飞线：从山东核心枢纽辐射至其他全部节点
    const flyLines = appConfig.nodes
      .filter((n) => n.id !== "shandong")
      .map((n) => ({
        fromName: "山东",
        toName: n.name,
        coords: [coreOrigin, n.coords],
        lineStyle: {
          color: n.level === "core" ? "#ffc857" : "#00e5ff",
          width: n.level === "core" ? 2.2 : 1.4,
          opacity: n.id === state.selectedNodeId ? 0.95 : 0.48,
          curveness: 0.22
        }
      }));

    // 散点节点数据
    const coreScatter = [];
    const hubScatter = [];
    const selectedScatter = [];

    appConfig.nodes.forEach((n) => {
      const item = {
        name: n.name,
        nodeId: n.id,
        value: [n.coords[0], n.coords[1], n.studentCount],
        phdCount: n.phdCount,
        masterCount: n.masterCount,
        teacherCount: n.teacherCount,
        studentCount: n.studentCount,
        highlightTag: n.highlightTag
      };
      if (n.id === state.selectedNodeId) {
        selectedScatter.push(item);
      } else if (n.level === "core") {
        coreScatter.push(item);
      } else {
        hubScatter.push(item);
      }
    });

    const option = {
      tooltip: {
        trigger: "item",
        backgroundColor: "rgba(6, 22, 54, 0.94)",
        borderColor: "#00e5ff",
        borderWidth: 1,
        padding: [8, 12],
        textStyle: { color: "#eef6ff", fontSize: 12 },
        formatter: (params) => {
          const d = params.data;
          if (!d || !d.nodeId) return "";
          return `
            <div style="font-weight:700;color:#00e5ff;margin-bottom:4px;">${escapeHtml(d.name)} · ${escapeHtml(d.highlightTag || "")}</div>
            <div>博士资源：<b style="color:#ffc857">${d.phdCount}</b> 人 ｜ 硕士资源：<b style="color:#00e5ff">${d.masterCount}</b> 人</div>
            <div>核心导师：<b style="color:#79b8ff">${d.teacherCount}</b> 人 ｜ 在册学员：<b style="color:#2ee59d">${formatNumber(d.studentCount)}</b> 人</div>
            <div style="margin-top:4px;font-size:11px;color:#8db3df;">点击查看完整高校与赋能优势 ↗</div>
          `;
        }
      },
      geo: [
        // 底层 3D 厚度投影层（还原参考大屏立体发光中国地图质感）
        {
          map: "china",
          roam: false,
          zoom: 1.24,
          center: [105.5, 36.2],
          layoutCenter: ["48%", "53.5%"],
          layoutSize: "102%",
          silent: true,
          itemStyle: {
            areaColor: "#06193b",
            borderColor: "rgba(0, 198, 255, 0.32)",
            borderWidth: 1.5,
            shadowColor: "rgba(0, 178, 255, 0.45)",
            shadowBlur: 28,
            shadowOffsetY: 10
          }
        },
        // 顶层发光主地图层
        {
          map: "china",
          roam: false,
          zoom: 1.24,
          center: [105.5, 36.2],
          layoutCenter: ["48%", "52%"],
          layoutSize: "102%",
          regions: regions,
          label: {
            show: false
          },
          itemStyle: {
            areaColor: {
              type: "radial",
              x: 0.52,
              y: 0.45,
              r: 0.72,
              colorStops: [
                { offset: 0, color: "#15468d" },
                { offset: 0.6, color: "#0d2e66" },
                { offset: 1, color: "#091e47" }
              ]
            },
            borderColor: "#48b9ff",
            borderWidth: 1.15
          },
          emphasis: {
            label: { show: false },
            itemStyle: {
              areaColor: "#1d63be",
              borderColor: "#00e5ff",
              borderWidth: 1.8
            }
          }
        }
      ],
      series: [
        // 动态飞线网络
        {
          name: "全国赋能网络",
          type: "lines",
          geoIndex: 1,
          coordinateSystem: "geo",
          zlevel: 2,
          effect: {
            show: true,
            period: 4.5,
            trailLength: 0.28,
            color: "#ffffff",
            symbolSize: 4
          },
          data: flyLines
        },
        // 京津鲁核心节点（金色发光）
        {
          name: "核心赋能中心",
          type: "effectScatter",
          coordinateSystem: "geo",
          geoIndex: 1,
          zlevel: 3,
          rippleEffect: { brushType: "stroke", scale: 3.4, period: 3.5 },
          symbolSize: 13,
          itemStyle: {
            color: "#ffc857",
            shadowBlur: 16,
            shadowColor: "#ffc857"
          },
          label: {
            show: true,
            position: "right",
            distance: 6,
            formatter: "{b}",
            color: "#ffe7a8",
            fontWeight: 700,
            fontSize: 12,
            backgroundColor: "rgba(9, 28, 66, 0.84)",
            borderColor: "rgba(255, 200, 87, 0.7)",
            borderWidth: 1,
            borderRadius: 4,
            padding: [2, 6]
          },
          data: coreScatter
        },
        // 全国学术协作节点（青色发光）
        {
          name: "全国协作节点",
          type: "effectScatter",
          coordinateSystem: "geo",
          geoIndex: 1,
          zlevel: 3,
          rippleEffect: { brushType: "stroke", scale: 2.8, period: 4.2 },
          symbolSize: 10,
          itemStyle: {
            color: "#00e5ff",
            shadowBlur: 12,
            shadowColor: "#00e5ff"
          },
          label: {
            show: true,
            position: "right",
            distance: 5,
            formatter: "{b}",
            color: "#d8f4ff",
            fontSize: 11.5,
            backgroundColor: "rgba(6, 22, 52, 0.75)",
            borderColor: "rgba(0, 229, 255, 0.45)",
            borderWidth: 1,
            borderRadius: 4,
            padding: [2, 5]
          },
          data: hubScatter
        },
        // 当前激活选中节点（高光脉冲）
        {
          name: "当前选中节点",
          type: "effectScatter",
          coordinateSystem: "geo",
          geoIndex: 1,
          zlevel: 4,
          rippleEffect: { brushType: "stroke", scale: 4.8, period: 2.2 },
          symbolSize: 16,
          itemStyle: {
            color: "#ffffff",
            borderColor: "#00e5ff",
            borderWidth: 3,
            shadowBlur: 24,
            shadowColor: "#00e5ff"
          },
          label: {
            show: true,
            position: "top",
            distance: 8,
            formatter: "★ {b}",
            color: "#031326",
            fontWeight: 800,
            fontSize: 12.5,
            backgroundColor: "#00e5ff",
            borderRadius: 5,
            padding: [3, 8]
          },
          data: selectedScatter
        }
      ]
    };

    charts.chinaMap.setOption(option, true);
  }

  // ==================== TAB 1：左侧底部科研与竞赛产出柱图 ====================
  function initLeftTrendChart() {
    charts.leftTrend = initEChart(document.getElementById("chartLeftTrend"));
    const t = appConfig.trends;
    charts.leftTrend.setOption({
      tooltip: {
        trigger: "axis",
        backgroundColor: "rgba(6,22,54,0.92)",
        borderColor: "#00e5ff",
        textStyle: { color: "#eef6ff", fontSize: 12 }
      },
      legend: {
        bottom: 2,
        itemWidth: 10,
        itemHeight: 8,
        textStyle: { color: "#8db3df", fontSize: 11 }
      },
      grid: { top: 18, left: 32, right: 12, bottom: 36 },
      xAxis: {
        type: "category",
        data: t.achievementLabels,
        axisLine: { lineStyle: { color: "rgba(94,231,255,0.28)" } },
        axisLabel: { color: "#8db3df", fontSize: 11 }
      },
      yAxis: {
        type: "value",
        splitLine: { lineStyle: { color: "rgba(56,152,255,0.12)", type: "dashed" } },
        axisLabel: { color: "#799dc7", fontSize: 10.5 }
      },
      series: [
        {
          name: "白名单竞赛奖项",
          type: "bar",
          barWidth: 10,
          itemStyle: {
            borderRadius: [3, 3, 0, 0],
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: "#00f0ff" },
              { offset: 1, color: "#1565d8" }
            ])
          },
          data: t.competitionAwards
        },
        {
          name: "科研论文产出",
          type: "bar",
          barWidth: 10,
          itemStyle: {
            borderRadius: [3, 3, 0, 0],
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: "#ffc857" },
              { offset: 1, color: "#c97a16" }
            ])
          },
          data: t.researchOutputs
        }
      ]
    });
  }

  // ==================== TAB 1：右侧顶部人才与导师结构环形图 ====================
  function initStructureDonutChart() {
    charts.structureDonut = initEChart(document.getElementById("chartStructureDonut"));
    renderStructureDonut();
  }

  function renderStructureDonut() {
    if (!charts.structureDonut) return;
    const totals = computeTotals();
    const items = [
      { name: "博士导师资源", value: totals.phd, color: "#ffc857" },
      { name: "硕士导师资源", value: totals.master, color: "#00e5ff" },
      { name: "高校教授/专家", value: totals.teacher, color: "#3b8eff" },
      { name: "京津鲁招募高校", value: totals.totalUniversities, color: "#2ee59d" }
    ];
    const sum = items.reduce((acc, it) => acc + it.value, 0) || 1;

    charts.structureDonut.setOption({
      tooltip: {
        trigger: "item",
        backgroundColor: "rgba(6,22,54,0.94)",
        borderColor: "#00e5ff",
        textStyle: { color: "#eef6ff", fontSize: 12 },
        formatter: "{b}: <b>{c}</b> ({d}%)"
      },
      title: {
        text: formatNumber(totals.mentorsTotal),
        subtext: "导师总团",
        left: "center",
        top: "38%",
        textStyle: { color: "#ffffff", fontSize: 22, fontWeight: 800 },
        subtextStyle: { color: "#9bc4ef", fontSize: 11.5 }
      },
      series: [
        {
          type: "pie",
          radius: ["58%", "80%"],
          center: ["50%", "50%"],
          avoidLabelOverlap: false,
          itemStyle: { borderRadius: 4, borderColor: "#071838", borderWidth: 2 },
          label: { show: false },
          data: items.map((i) => ({
            name: i.name,
            value: i.value,
            itemStyle: { color: i.color }
          }))
        }
      ]
    });

    const legendEl = document.getElementById("structureLegend");
    legendEl.innerHTML = items
      .map((i) => {
        const pct = Math.round((i.value / sum) * 100);
        const unit = i.name.includes("高校") ? "所" : "人";
        return `
          <div class="sl-row" style="border-left-color:${i.color}">
            <div class="sl-top">
              <span class="sl-name">${i.name}</span>
              <span>
                <span class="sl-val" style="color:${i.color}">${formatNumber(i.value)}${unit}</span>
                <span class="sl-pct">${pct}%</span>
              </span>
            </div>
            <div class="sl-bar-track">
              <div class="sl-bar-fill" style="width:${Math.max(pct, 6)}%;background:${i.color};box-shadow:0 0 8px ${i.color};"></div>
            </div>
          </div>`;
      })
      .join("");
  }

  // ==================== TAB 1：右侧底部双图（含今年/去年切换） ====================
  function initRightDualCharts() {
    charts.rightEmpower = initEChart(document.getElementById("chartRightEmpower"));
    charts.rightMonthly = initEChart(document.getElementById("chartRightMonthly"));

    document.querySelectorAll("#yearSwitch .yr-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeYear = btn.dataset.year;
        document.querySelectorAll("#yearSwitch .yr-btn").forEach((b) => {
          b.classList.toggle("active", b.dataset.year === state.activeYear);
        });
        renderRightDualCharts();
      });
    });

    renderRightDualCharts();
  }

  function renderRightDualCharts() {
    const yr = state.activeYear;
    const emp = appConfig.trends.empowerOverview[yr];
    const mon = appConfig.trends.monthly[yr];

    charts.rightEmpower.setOption({
      tooltip: {
        trigger: "axis",
        backgroundColor: "rgba(6,22,54,0.92)",
        borderColor: "#00e5ff",
        textStyle: { color: "#eef6ff", fontSize: 12 }
      },
      grid: { top: 14, left: 36, right: 12, bottom: 24 },
      xAxis: {
        type: "category",
        data: emp.labels,
        axisLine: { lineStyle: { color: "rgba(94,231,255,0.28)" } },
        axisLabel: { color: "#9bc2eb", fontSize: 10.5 }
      },
      yAxis: {
        type: "value",
        splitLine: { lineStyle: { color: "rgba(56,152,255,0.12)", type: "dashed" } },
        axisLabel: { color: "#799dc7", fontSize: 10 }
      },
      series: [
        {
          name: "成果数",
          type: "bar",
          barWidth: 18,
          data: emp.values.map((v, idx) => ({
            value: v,
            itemStyle: {
              borderRadius: [4, 4, 0, 0],
              color:
                idx === 2
                  ? new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                      { offset: 0, color: "#ffd369" },
                      { offset: 1, color: "#c27c19" }
                    ])
                  : new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                      { offset: 0, color: "#00e5ff" },
                      { offset: 1, color: "#195ec7" }
                    ])
            }
          }))
        }
      ]
    });

    charts.rightMonthly.setOption({
      tooltip: {
        trigger: "axis",
        backgroundColor: "rgba(6,22,54,0.92)",
        borderColor: "#00e5ff",
        textStyle: { color: "#eef6ff", fontSize: 12 }
      },
      legend: {
        bottom: 2,
        itemWidth: 10,
        itemHeight: 8,
        textStyle: { color: "#8db3df", fontSize: 10.5 }
      },
      grid: { top: 14, left: 36, right: 12, bottom: 34 },
      xAxis: {
        type: "category",
        data: appConfig.trends.monthly.months,
        axisLine: { lineStyle: { color: "rgba(94,231,255,0.28)" } },
        axisLabel: { color: "#8db3df", fontSize: 10 }
      },
      yAxis: {
        type: "value",
        splitLine: { lineStyle: { color: "rgba(56,152,255,0.12)", type: "dashed" } },
        axisLabel: { color: "#799dc7", fontSize: 10 }
      },
      series: [
        {
          name: "月服务学员",
          type: "bar",
          barWidth: 7,
          itemStyle: {
            borderRadius: [2, 2, 0, 0],
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: "#2ee59d" },
              { offset: 1, color: "#0c8570" }
            ])
          },
          data: mon.students
        },
        {
          name: "项目交付数",
          type: "bar",
          barWidth: 7,
          itemStyle: {
            borderRadius: [2, 2, 0, 0],
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: "#ffc857" },
              { offset: 1, color: "#c97a16" }
            ])
          },
          data: mon.projects
        }
      ]
    });
  }

  // ==================== TAB 2：AI 贯通平台与高校生态 ====================
  const MODULE_ICONS = {
    baoyan: `<svg viewBox="0 0 24 24" fill="none"><path d="M12 3 2 8l10 5 10-5-10-5Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M6 10.5V16c0 1.8 2.7 3 6 3s6-1.2 6-3v-5.5" stroke="currentColor" stroke-width="1.8"/></svg>`,
    kaoyan: `<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="4" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/></svg>`,
    shenbo: `<svg viewBox="0 0 24 24" fill="none"><path d="M9 3h6M10 3v5l-4.8 8.2A2 2 0 0 0 6.9 19h10.2a2 2 0 0 0 1.7-2.8L14 8V3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    liuxue: `<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.8"/><path d="M3 12h18M12 3a13 13 0 0 1 0 18M12 3a13 13 0 0 0 0 18" stroke="currentColor" stroke-width="1.5"/></svg>`,
    jiuye: `<svg viewBox="0 0 24 24" fill="none"><rect x="3" y="7" width="18" height="13" rx="2" stroke="currentColor" stroke-width="1.8"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 12h18" stroke="currentColor" stroke-width="1.8"/></svg>`,
    pingyou: `<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="9" r="5" stroke="currentColor" stroke-width="1.8"/><path d="M9 13.5 7.5 21l4.5-2.2L16.5 21 15 13.5" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>`
  };

  const ENGINE_STEP_ICONS = {
    agent: `<svg viewBox="0 0 40 40" fill="none"><rect x="10" y="10" width="20" height="20" rx="5" fill="rgba(0,229,255,0.16)" stroke="#38e8ff" stroke-width="1.6"/><path d="M15 6v4M20 5v5M25 6v4M15 30v4M20 30v5M25 30v4M6 15h4M5 20h5M6 25h4M30 15h4M30 20h5M30 25h4" stroke="#00e5ff" stroke-width="1.5" stroke-linecap="round"/><polygon points="20,14 26,20 20,26 14,20" fill="rgba(0,229,255,0.38)" stroke="#9cf5ff" stroke-width="1.4"/><circle cx="20" cy="20" r="2.2" fill="#ffffff"/></svg>`,
    mentor: `<svg viewBox="0 0 40 40" fill="none"><circle cx="20" cy="20" r="14" stroke="rgba(83,168,255,0.42)" stroke-width="1.2" stroke-dasharray="3 3"/><circle cx="20" cy="14" r="4.2" fill="rgba(83,168,255,0.28)" stroke="#7cc2ff" stroke-width="1.6"/><path d="M12.5 28.5c0-4.1 3.4-6.8 7.5-6.8s7.5 2.7 7.5 6.8" fill="rgba(59,142,255,0.18)" stroke="#7cc2ff" stroke-width="1.6" stroke-linecap="round"/><circle cx="9.5" cy="17.5" r="2.4" fill="rgba(0,229,255,0.28)" stroke="#5ee7ff" stroke-width="1.3"/><circle cx="30.5" cy="17.5" r="2.4" fill="rgba(0,229,255,0.28)" stroke="#5ee7ff" stroke-width="1.3"/><path d="M11.8 18.8 15.8 21M28.2 18.8 24.2 21" stroke="#53a8ff" stroke-width="1.2" stroke-linecap="round"/></svg>`,
    goal: `<svg viewBox="0 0 40 40" fill="none"><path d="M20 5.5 32 10.5v9.2c0 7.4-5.1 13.5-12 15.5-6.9-2-12-8.1-12-15.5v-9.2L20 5.5Z" fill="rgba(255,200,87,0.16)" stroke="#ffd66b" stroke-width="1.6" stroke-linejoin="round"/><path d="m20 11.5 2.1 4.4 4.8.7-3.5 3.4.8 4.8-4.2-2.2-4.2 2.2.8-4.8-3.5-3.4 4.8-.7 2.1-4.4Z" fill="rgba(255,214,107,0.45)" stroke="#fff0b8" stroke-width="1.2" stroke-linejoin="round"/><path d="M13 30.5c2.2 1.8 4.5 2.9 7 3.5 2.5-.6 4.8-1.7 7-3.5" stroke="#ffc857" stroke-width="1.4" stroke-linecap="round"/></svg>`
  };

  const MODULE_VISUAL_META = {
    baoyan: {
      tagline: "校本 90% 学业 + 10% 综测精准卡位 · 课题组实战突围",
      agentShort: "规则检索 · 综测预警",
      agentSub: "政策秒查 / 8·31节点监控",
      mentorShort: "课题组实战带教",
      mentorSub: "核心导师领衔 · 八步论文实训",
      goalShort: "推免资格 + 名校Offer",
      goalSub: "一校一策 · 真实成果兑现"
    },
    kaoyan: {
      tagline: "院校报录比精准研判 × 科研竞赛建立复试壁垒",
      agentShort: "考情研判 · 错题图谱",
      agentSub: "梯度择校 / 进度动态追踪",
      mentorShort: "初复试科研背提",
      mentorSub: "名校硕博带教 · 重难点突破",
      goalShort: "高分上岸 + 复试壁垒",
      goalSub: "初试提分 · 复试全真演练"
    },
    shenbo: {
      tagline: "前沿学术脉络深度训练 × 高阶代表作定向匹配博导",
      agentShort: "文献追踪 · RP诊断",
      agentSub: "博导画像匹配 / 结构诊断",
      mentorShort: "博导方向定向匹配",
      mentorSub: "博士后/青年学者 1V1 指导",
      goalShort: "核心代表作 + 申博录取",
      goalSub: "高质量 RP · 精准套磁考核"
    },
    liuxue: {
      tagline: "全球名校项目精准匹配 × 真实课题组科研硬核背提",
      agentShort: "项目匹配 · 进度管控",
      agentSub: "海外项目检索 / 标化节奏",
      mentorShort: "科研实践 + 文书精修",
      mentorSub: "高辨识度背景 · 差异化文书",
      goalShort: "全球名校硕博直通",
      goalSub: "网申统筹 · 全英面试冲刺"
    },
    jiuye: {
      tagline: "核心岗位能力矩阵拆解 × 真实产学研作品集驱动",
      agentShort: "岗位能力矩阵拆解",
      agentSub: "亮点提炼 / AI 模拟面试反馈",
      mentorShort: "产学研项目作品集",
      mentorSub: "行业导师带练 · 优质实习对接",
      goalShort: "优质实习 + 高薪Offer",
      goalSub: "实战作品替代空泛简历"
    },
    pingyou: {
      tagline: "全周期成长档案自动沉淀 × 国奖省优综合素质布局",
      agentShort: "成长档案自动归档",
      agentSub: "学业竞赛履历 · 标准对标",
      mentorShort: "综合素质精准布局",
      mentorSub: "申报材料打磨 · 答辩演练",
      goalShort: "国奖/评优高说服力",
      goalSub: "入党/国奖/省优闭环跃升"
    }
  };

  const DISCIPLINE_ICONS = {
    // 哲学：思考者侧影与智慧火花
    "AI + 哲学": `<svg viewBox="0 0 24 24" fill="none"><path d="M9.5 19v-2.2a6.5 6.5 0 1 1 8.5-6.2c0 2.3-1.2 4.3-3 5.5V19h-5.5Z" fill="rgba(255,215,115,0.16)" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M12.2 8.2v3.6M10.4 10h3.6M9.5 21h5.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>`,
    // 经济学：阶梯柱状图 + 金融上升曲线
    "AI + 经济学": `<svg viewBox="0 0 24 24" fill="none"><rect x="4" y="13" width="3.5" height="6" rx="0.8" fill="rgba(255,215,115,0.22)" stroke="currentColor" stroke-width="1.5"/><rect x="10.2" y="10" width="3.5" height="9" rx="0.8" fill="rgba(255,215,115,0.22)" stroke="currentColor" stroke-width="1.5"/><rect x="16.5" y="7" width="3.5" height="12" rx="0.8" fill="rgba(255,215,115,0.28)" stroke="currentColor" stroke-width="1.5"/><path d="M4.5 9.5 10.5 6l4 2 5-4.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    // 法学：对称司法天平
    "AI + 法学": `<svg viewBox="0 0 24 24" fill="none"><path d="M12 3.5v16.5M7 20h10M5.5 7.5h13" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M5.5 7.5 3 13.5h5L5.5 7.5Zm13 0-2.5 6h5l-2.5-6Z" fill="rgba(255,215,115,0.2)" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M3 13.5a2.5 2.5 0 0 0 5 0m8 0a2.5 2.5 0 0 0 5 0" stroke="currentColor" stroke-width="1.6"/></svg>`,
    // 教育学：学位帽与帽穗
    "AI + 教育学": `<svg viewBox="0 0 24 24" fill="none"><path d="M12 4 2.5 9 12 14l9.5-5L12 4Z" fill="rgba(255,215,115,0.2)" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M6.5 11.2v4.6c0 1.6 2.5 2.8 5.5 2.8s5.5-1.2 5.5-2.8v-4.6M20.5 9.5v6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>`,
    // 文学：翻开的书卷与羽毛笔
    "AI + 文学": `<svg viewBox="0 0 24 24" fill="none"><path d="M3.5 6.5A2.5 2.5 0 0 1 6 4h5.5v15.5H6A2.5 2.5 0 0 0 3.5 21V6.5Z" fill="rgba(255,215,115,0.16)" stroke="currentColor" stroke-width="1.6"/><path d="M20.5 6.5A2.5 2.5 0 0 0 18 4h-5.5v15.5H18a2.5 2.5 0 0 1 2.5 1.5V6.5Z" fill="rgba(255,215,115,0.16)" stroke="currentColor" stroke-width="1.6"/><path d="m14.5 13.5 5-6.5c.8-1 .5-2.3-.5-2.8-1-.4-2.1 0-2.7 1l-3.3 5.8 1.5 2.5Z" fill="rgba(255,215,115,0.32)" stroke="currentColor" stroke-width="1.4"/></svg>`,
    // 历史学：古典立柱与三角山墙
    "AI + 历史学": `<svg viewBox="0 0 24 24" fill="none"><path d="M3 9h18L12 3.8 3 9Z" fill="rgba(255,215,115,0.22)" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M6 9v8.5M10 9v8.5M14 9v8.5M18 9v8.5M4 17.5h16M3 20h18" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>`,
    // 理学：三轨道原子核
    "AI + 理学": `<svg viewBox="0 0 24 24" fill="none"><ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(35 12 12)" stroke="currentColor" stroke-width="1.5"/><ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(-35 12 12)" stroke="currentColor" stroke-width="1.5"/><ellipse cx="12" cy="12" rx="3.6" ry="9" stroke="currentColor" stroke-width="1.5"/><circle cx="12" cy="12" r="2.2" fill="currentColor"/></svg>`,
    // 工学：精密八齿机械齿轮
    "AI + 工学": `<svg viewBox="0 0 24 24" fill="none"><path d="m10.3 3.2.6-1.2h2.2l.6 1.2a7 7 0 0 1 1.9.8l1.3-.5 1.6 1.6-.5 1.3c.3.6.6 1.2.8 1.9l1.2.6v2.2l-1.2.6a7 7 0 0 1-.8 1.9l.5 1.3-1.6 1.6-1.3-.5a7 7 0 0 1-1.9.8l-.6 1.2h-2.2l-.6-1.2a7 7 0 0 1-1.9-.8l-1.3.5-1.6-1.6.5-1.3a7 7 0 0 1-.8-1.9l-1.2-.6v-2.2l1.2-.6c.2-.7.5-1.3.8-1.9l-.5-1.3 1.6-1.6 1.3.5c.6-.3 1.2-.6 1.9-.8Z" fill="rgba(255,215,115,0.18)" stroke="currentColor" stroke-width="1.5"/><circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="1.7"/></svg>`,
    // 农学：饱满稻穗与嫩叶
    "AI + 农学": `<svg viewBox="0 0 24 24" fill="none"><path d="M12 21V6.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M12 15.5c-3.6 0-6-2.2-6-5.2 3.2 0 6 2 6 5.2Zm0-4.2c3.6 0 6-2.2 6-5.2-3.2 0-6 2-6 5.2Z" fill="rgba(255,215,115,0.22)" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12 6.5c-1.8-1.4-2-3.2 0-4.3 2 1.1 1.8 2.9 0 4.3ZM6 21h12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    // 医学：听诊器与生命心电
    "AI + 医学": `<svg viewBox="0 0 24 24" fill="none"><path d="M6 4v5a4 4 0 0 0 8 0V4M4.5 4h2M13.5 4h2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M10 13v2.5a4.5 4.5 0 0 0 9 0v-2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="19" cy="11.5" r="2.2" fill="rgba(255,215,115,0.28)" stroke="currentColor" stroke-width="1.6"/></svg>`
  };

  const PRODUCT_VISUAL_META = {
    "启航版": { lv: "LV.1", tierName: "筑基", accent: "cyan", shortTag: "系统规划 · 筑基", chips: ["10+10课时提分", "科研新锐·冲EI", "省奖·120%退费"] },
    "领航版": { lv: "LV.2", tierName: "跃升", accent: "blue", shortTag: "科研竞赛强化", chips: ["20+20课时提分", "冲SCI三/四区", "国奖·全真面试"] },
    "旗舰版": { lv: "LV.3", tierName: "冲刺", accent: "gold", shortTag: "C9/华五定向", chips: ["30+30课时提分", "双EI/冲SCI一二区", "一校一策冲刺"] },
    "新锐版": { lv: "STEP 1", tierName: "启蒙", accent: "cyan", shortTag: "课题组启蒙", chips: ["校内教授带教", "综述矩阵+选题", "冲刺EI会议"] },
    "卓研版": { lv: "STEP 2", tierName: "进阶", accent: "blue", shortTag: "实证能力进阶", chips: ["实验与数据分析", "EI目标·冲SCI三四区", "对标当届认定"] },
    "领军版": { lv: "STEP 3", tierName: "攻坚", accent: "gold", shortTag: "高区科研攻坚", chips: ["双EI/SCI三四区", "冲刺SCI一/二区", "支持高端定制"] },
    "薪火计划": { lv: "TIER 1", tierName: "省奖", accent: "cyan", shortTag: "省奖破冰", chips: ["84项白名单选赛", "理工/经管分类", "120%退费保障"] },
    "凌云计划": { lv: "TIER 2", tierName: "国奖", accent: "blue", shortTag: "国赛奖项跃升", chips: ["创新点实证深化", "高阶成果交付", "国赛级多轮答辩"] },
    "领衔计划": { lv: "TIER 3", tierName: "领航", accent: "gold", shortTag: "项目负责人", chips: ["主导顶层架构", "攻克核心技术", "顶赛高端定制"] }
  };

  const STRENGTH_META = [
    {
      shortSub: "省内未获省奖退120%",
      gold: true,
      icon: `<svg viewBox="0 0 24 24" fill="none"><path d="M12 2.5 4.5 6v5.8c0 5.1 3.4 9.6 7.5 10.7 4.1-1.1 7.5-5.6 7.5-10.7V6L12 2.5Z" stroke="currentColor" stroke-width="1.8"/><path d="m8.8 12 2.2 2.2 4.5-4.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`
    },
    {
      shortSub: "一院一策 · 校内课题组",
      gold: false,
      icon: `<svg viewBox="0 0 24 24" fill="none"><path d="M12 3 3 8l9 5 9-5-9-5Z" stroke="currentColor" stroke-width="1.8"/><path d="M5 10v6l7 4 7-4v-6" stroke="currentColor" stroke-width="1.8"/></svg>`
    },
    {
      shortSub: "六大智能体 × 十大学科",
      gold: false,
      icon: `<svg viewBox="0 0 24 24" fill="none"><rect x="6" y="6" width="12" height="12" rx="2.5" stroke="currentColor" stroke-width="1.8"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`
    },
    {
      shortSub: "连续档案 · 代际反哺",
      gold: false,
      icon: `<svg viewBox="0 0 24 24" fill="none"><circle cx="7" cy="12" r="3" stroke="currentColor" stroke-width="1.8"/><circle cx="17" cy="7" r="3" stroke="currentColor" stroke-width="1.8"/><circle cx="17" cy="17" r="3" stroke="currentColor" stroke-width="1.8"/><path d="M9.6 10.7 14.4 8.3M9.6 13.3l4.8 2.4" stroke="currentColor" stroke-width="1.8"/></svg>`
    },
    {
      shortSub: "真实课题实战带教",
      gold: false,
      icon: `<svg viewBox="0 0 24 24" fill="none"><path d="M9 3h6M10 3v5l-4.5 7.8A2 2 0 0 0 7.2 19h9.6a2 2 0 0 0 1.7-3.2L14 8V3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`
    },
    {
      shortSub: "论文竞赛直击名校复试",
      gold: true,
      icon: `<svg viewBox="0 0 24 24" fill="none"><path d="M8 4h8v5a4 4 0 0 1-8 0V4Z" stroke="currentColor" stroke-width="1.8"/><path d="M8 6H5a2 2 0 0 0 0 4h3M16 6h3a2 2 0 0 1 0 4h-3M12 13v4M8 20h8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`
    }
  ];

  function initEcoPlatformView() {
    renderCoreModules();
    renderDisciplines();
    renderProductSection();
    renderStrengths();
    initUniDirectoryControls();
    renderUniDirectory();

    // 高校地图模式切换（京津鲁全域 vs 山东10城）
    document.querySelectorAll("#recruitMapMode .mode-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.recruitMapMode = btn.dataset.mode;
        document.querySelectorAll("#recruitMapMode .mode-btn").forEach((b) => {
          b.classList.toggle("active", b.dataset.mode === state.recruitMapMode);
        });
        if (state.recruitMapMode === "sd") {
          setUniFilter("shandong", "all");
        } else {
          setUniFilter("all", "all");
        }
        renderRecruitMap();
      });
    });
  }

  function renderCoreModules() {
    const grid = document.getElementById("coreModuleGrid");
    grid.innerHTML = appConfig.coreModules
      .map((m) => {
        const iconSvg = MODULE_ICONS[m.id] || MODULE_ICONS.baoyan;
        return `
        <div class="mod-card ${m.id === state.activeModuleId ? "active" : ""}" data-mod-id="${m.id}">
          <div class="mod-icon-wrap">${iconSvg}</div>
          <span class="mod-name">${escapeHtml(m.name)}</span>
          <span class="mod-badge">${escapeHtml(m.badge)}</span>
        </div>`;
      })
      .join("");

    grid.querySelectorAll(".mod-card").forEach((card) => {
      card.addEventListener("click", () => {
        state.activeModuleId = card.dataset.modId;
        renderCoreModules();
      });
    });

    const activeMod =
      appConfig.coreModules.find((m) => m.id === state.activeModuleId) || appConfig.coreModules[0];
    const meta = MODULE_VISUAL_META[activeMod.id] || {
      tagline: activeMod.keywords || "AI 智能体 × 专业导师 × 真实成果交付",
      agentShort: "智能诊断追踪",
      agentSub: "精准规划 · 动态预警",
      mentorShort: "专业导师带教",
      mentorSub: "课题组实战 · 全程把关",
      goalShort: "真实成果交付",
      goalSub: "多维能力 · 闭环跃升"
    };
    const delivList = (activeMod.deliverables || []).slice(0, 4);
    const detailBox = document.getElementById("moduleDetailBox");
    detailBox.innerHTML = `
      <div class="mdb-head">
        <div class="mdb-title">
          <span class="mdb-title-dot"></span>
          <span>${escapeHtml(activeMod.name)} · 贯通培养引擎</span>
        </div>
        <span class="mdb-tag">${escapeHtml(activeMod.badge)}</span>
      </div>
      <div class="mdb-tagline" title="${escapeHtml(meta.tagline)}">${escapeHtml(meta.tagline)}</div>
      <div class="mdb-pipeline">
        <div class="mdb-step accent-cyan">
          <div class="mdb-step-top">
            <span class="mdb-step-num">01</span>
            <span class="mdb-step-lbl">AI 智能体</span>
          </div>
          <div class="mdb-step-icon">${ENGINE_STEP_ICONS.agent}</div>
          <div class="mdb-step-val" title="${escapeHtml(meta.agentShort)}">${escapeHtml(meta.agentShort)}</div>
          <div class="mdb-step-sub" title="${escapeHtml(meta.agentSub)}">${escapeHtml(meta.agentSub)}</div>
        </div>
        <div class="mdb-arrow" aria-hidden="true">❯</div>
        <div class="mdb-step accent-blue">
          <div class="mdb-step-top">
            <span class="mdb-step-num">02</span>
            <span class="mdb-step-lbl">专业导师</span>
          </div>
          <div class="mdb-step-icon">${ENGINE_STEP_ICONS.mentor}</div>
          <div class="mdb-step-val" title="${escapeHtml(meta.mentorShort)}">${escapeHtml(meta.mentorShort)}</div>
          <div class="mdb-step-sub" title="${escapeHtml(meta.mentorSub)}">${escapeHtml(meta.mentorSub)}</div>
        </div>
        <div class="mdb-arrow" aria-hidden="true">❯</div>
        <div class="mdb-step accent-gold">
          <div class="mdb-step-top">
            <span class="mdb-step-num">03</span>
            <span class="mdb-step-lbl">成果目标</span>
          </div>
          <div class="mdb-step-icon">${ENGINE_STEP_ICONS.goal}</div>
          <div class="mdb-step-val" title="${escapeHtml(meta.goalShort)}">${escapeHtml(meta.goalShort)}</div>
          <div class="mdb-step-sub" title="${escapeHtml(meta.goalSub)}">${escapeHtml(meta.goalSub)}</div>
        </div>
      </div>
      <div class="mdb-deliv-head">
        <span>核心可验证成果交付</span>
        <span class="mdb-deliv-line" aria-hidden="true"></span>
        <span class="mdb-deliv-cnt">${delivList.length} 项闭环</span>
      </div>
      <div class="mdb-deliv-wrap">
        ${delivList
          .map(
            (d) => `
          <div class="mdb-deliv-tag" title="${escapeHtml(d)}">
            <span class="mdb-check">✓</span>
            <span>${escapeHtml(d)}</span>
          </div>`
          )
          .join("")}
      </div>
    `;
  }

  function renderDisciplines() {
    document.getElementById("disciplineGrid").innerHTML = appConfig.disciplines
      .map((d) => {
        const iconSvg = DISCIPLINE_ICONS[d.name] || DISCIPLINE_ICONS["AI + 工学"];
        const compactName = d.name.replace(/\s*\+\s*/g, "+");
        return `
        <div class="disc-item" title="${escapeHtml(d.name)}：${escapeHtml(d.focus)}">
          <div class="disc-icon">${iconSvg}</div>
          <span class="disc-name">${escapeHtml(compactName)}</span>
        </div>`;
      })
      .join("");
  }

  function renderProductSection() {
    const tabsEl = document.getElementById("productCatTabs");
    const countMap = { full: "3档", research: "3档", competition: "3档", escort: "1V1" };
    tabsEl.innerHTML = appConfig.productCategories
      .map((c) => {
        const shortName = c.name.split("（")[0].replace("专项", "").replace("服务", "");
        return `
          <button class="pt-btn ${c.id === state.activeProductCatId ? "active" : ""}" data-cat="${c.id}">
            <span>${escapeHtml(shortName)}</span>
            <span class="pt-count">${countMap[c.id] || `${c.items.length}项`}</span>
          </button>`;
      })
      .join("");

    tabsEl.querySelectorAll(".pt-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeProductCatId = btn.dataset.cat;
        renderProductSection();
      });
    });

    const cat =
      appConfig.productCategories.find((c) => c.id === state.activeProductCatId) ||
      appConfig.productCategories[0];
    const listEl = document.getElementById("productCardList");

    if (cat.id === "escort") {
      listEl.innerHTML = `
        <div class="escort-showcase">
          <div class="escort-hero">
            <div>
              <div class="escort-title">大学发展护航服务</div>
              <div class="escort-sub">适用：准大学生与大一起步期学生及家长</div>
            </div>
            <span class="escort-badge">1V1咨询 + 半年陪跑</span>
          </div>
          <div class="escort-pillars">
            <div class="escort-pillar">
              <div class="ep-icon">${MODULE_ICONS.pingyou}</div>
              <div class="ep-title">优秀学长 1V1</div>
              <div class="ep-tag">学生会主席 / 国奖得主</div>
            </div>
            <div class="escort-pillar">
              <div class="ep-icon">${MODULE_ICONS.baoyan}</div>
              <div class="ep-title">大学起步规划</div>
              <div class="ep-tag">学习 · 社团 · 专业发展</div>
            </div>
            <div class="escort-pillar">
              <div class="ep-icon">${MODULE_ICONS.shenbo}</div>
              <div class="ep-title">科研竞赛衔接</div>
              <div class="ep-tag">打破起步期信息差</div>
            </div>
          </div>
          <div class="escort-flow">半年持续答疑把准节奏 ➔ 灵活升级全程 / 科研 / 竞赛专项体系</div>
        </div>
      `;
      return;
    }

    listEl.innerHTML = cat.items
      .map((p, idx) => {
        const meta = PRODUCT_VISUAL_META[p.name] || {
          lv: `LV.${idx + 1}`,
          tierName: `第${idx + 1}阶`,
          accent: idx === 2 ? "gold" : idx === 1 ? "blue" : "cyan",
          shortTag: p.tag,
          chips: p.highlights.slice(0, 3)
        };
        return `
        <div class="prod-tier-card tier-${meta.accent}">
          <div class="ptc-crest">
            <span class="ptc-lv">${escapeHtml(meta.lv)}</span>
            <span class="ptc-tier-name">${escapeHtml(meta.tierName)}</span>
          </div>
          <div class="ptc-body">
            <div class="ptc-head">
              <span class="ptc-name">${escapeHtml(meta.tierName)} · ${escapeHtml(p.name)}</span>
              <span class="ptc-tag">${escapeHtml(meta.shortTag)}</span>
            </div>
            <div class="ptc-metrics">
              ${meta.chips
                .map((c) => {
                  const isGold = /120%|SCI一|一校一策|高端定制|顶赛/.test(c);
                  return `<span class="prod-metric-pill ${isGold ? "gold-chip" : ""}">${escapeHtml(c)}</span>`;
                })
                .join("")}
            </div>
          </div>
        </div>`;
      })
      .join("");
  }

  function renderStrengths() {
    document.getElementById("strengthsGrid").innerHTML = appConfig.coreStrengths
      .map((s, idx) => {
        const meta = STRENGTH_META[idx] || STRENGTH_META[0];
        return `
        <div class="str-card" title="${escapeHtml(s.subtitle)}">
          <div class="str-icon-box ${meta.gold ? "gold" : ""}">${meta.icon}</div>
          <div class="str-text">
            <span class="str-title">${escapeHtml(s.title)}</span>
            <span class="str-tag">${escapeHtml(meta.shortSub)}</span>
          </div>
          <span class="str-no-wm">${escapeHtml(s.no)}</span>
        </div>`;
      })
      .join("");
  }

  function initUniDirectoryControls() {
    document.querySelectorAll("#uniFilterBar .uf-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        setUniFilter(btn.dataset.region, "all");
      });
    });
  }

  function setUniFilter(region, sdCity) {
    state.uniFilterRegion = region;
    state.uniFilterSdCity = sdCity || "all";

    document.querySelectorAll("#uniFilterBar .uf-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.region === region);
    });
    renderUniDirectory();
  }

  function renderUniDirectory() {
    const groups = appConfig.recruitmentGroups;
    const subEl = document.getElementById("sdCitySubfilter");

    // 山东城市细化筛选条
    if (state.uniFilterRegion === "shandong") {
      subEl.style.display = "flex";
      const sdTotal = groups.shandong?.count ?? groups.shandong?.schools?.length ?? 32;
      const cityBtns = [
        `<button class="city-pill ${state.uniFilterSdCity === "all" ? "active" : ""}" data-city="all">山东全部 (${sdTotal})</button>`
      ];
      appConfig.shandongCities.forEach((c) => {
        cityBtns.push(
          `<button class="city-pill ${state.uniFilterSdCity === c.shortName ? "active" : ""}" data-city="${escapeHtml(c.shortName)}">${escapeHtml(c.shortName)} ${c.schools.length}</button>`
        );
      });
      subEl.innerHTML = cityBtns.join("");
      subEl.querySelectorAll(".city-pill").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.uniFilterSdCity = btn.dataset.city;
          renderUniDirectory();
        });
      });
    } else {
      subEl.style.display = "none";
    }

    let list = [];
    if (state.uniFilterRegion === "all") {
      list = [
        ...groups.shandong.schools,
        ...groups.beijing.schools,
        ...groups.tianjin.schools
      ];
    } else if (state.uniFilterRegion === "shandong") {
      list = groups.shandong.schools.filter(
        (s) => state.uniFilterSdCity === "all" || s.city === state.uniFilterSdCity
      );
    } else {
      list = groups[state.uniFilterRegion]?.schools || [];
    }

    document.getElementById("uniDirectoryGrid").innerHTML = list
      .map(
        (s) => `
        <div class="dir-card">
          <span>${escapeHtml(s.name)}</span>
          <span class="dir-city">${escapeHtml(s.city)}</span>
        </div>`
      )
      .join("");
  }

  // ==================== TAB 2：京津鲁分屏放大 / 山东10城高校互动地图 ====================
  function ensureJjlMapRegistered() {
    if (ensureJjlMapRegistered._done || !window.__CHINA_GEOJSON__ || !window.echarts) return;
    const targetNames = new Set(["北京市", "天津市", "山东省", "河北省"]);
    const jjlFeatures = (window.__CHINA_GEOJSON__.features || []).filter((f) =>
      targetNames.has(f?.properties?.name)
    );
    window.echarts.registerMap("jingjinlu", {
      type: "FeatureCollection",
      features: jjlFeatures
    });
    ensureJjlMapRegistered._done = true;
  }

  function handleJjlRegionClick(name) {
    if (!name) return;
    if (name.includes("山东")) setUniFilter("shandong", "all");
    else if (name.includes("北京")) setUniFilter("beijing", "all");
    else if (name.includes("天津")) setUniFilter("tianjin", "all");
  }

  function initRecruitMapChart() {
    ensureJjlMapRegistered();

    charts.recruitChinaMini = initEChart(document.getElementById("recruitChinaMini"));
    charts.recruitJjlZoom = initEChart(document.getElementById("recruitJjlZoom"));
    charts.recruitSdChart = initEChart(document.getElementById("recruitSdChart"));

    charts.recruitChinaMini.on("click", (params) => {
      handleJjlRegionClick(params.name);
    });

    charts.recruitJjlZoom.on("click", (params) => {
      const target = params.data?.regionName || params.name;
      handleJjlRegionClick(target);
      if (params.data?.count) {
        showToast(`已筛选 ${params.data.name} 合作高校（${params.data.count} 所）`);
      }
    });

    charts.recruitSdChart.on("click", (params) => {
      const hit = appConfig.shandongCities.find(
        (c) => c.city === params.name || c.shortName === params.name
      );
      if (hit) {
        setUniFilter("shandong", hit.shortName);
        showToast(`已筛选 ${hit.shortName} 高校（${hit.schools.length} 所）`);
      }
    });
  }

  function renderRecruitMap() {
    const splitEl = document.getElementById("recruitSplitView");
    const sdEl = document.getElementById("recruitSdView");
    if (!splitEl || !sdEl) return;

    const isJjl = state.recruitMapMode === "jjl";
    splitEl.classList.toggle("active", isJjl);
    sdEl.classList.toggle("active", !isJjl);

    if (isJjl) {
      if (!charts.recruitChinaMini || !charts.recruitJjlZoom) return;

      // 1. 左侧：全国区位缩略图（标注京津鲁聚焦光环）
      charts.recruitChinaMini.setOption(
        {
          geo: {
            map: "china",
            roam: false,
            zoom: 1.18,
            center: [105, 36.2],
            label: { show: false },
            itemStyle: {
              areaColor: "#0a2048",
              borderColor: "rgba(72, 185, 255, 0.25)",
              borderWidth: 0.9
            },
            regions: [
              {
                name: "山东省",
                itemStyle: { areaColor: "#149a89", borderColor: "#5effdc", borderWidth: 1.4 }
              },
              {
                name: "北京市",
                itemStyle: { areaColor: "#247eff", borderColor: "#75efff", borderWidth: 1.4 }
              },
              {
                name: "天津市",
                itemStyle: { areaColor: "#e28240", borderColor: "#ffd885", borderWidth: 1.4 }
              }
            ],
            emphasis: {
              label: { show: false },
              itemStyle: { areaColor: "rgba(0, 186, 255, 0.45)" }
            }
          },
          series: [
            {
              type: "scatter",
              coordinateSystem: "geo",
              symbol: "circle",
              symbolSize: 34,
              silent: true,
              itemStyle: {
                color: "rgba(255, 200, 87, 0.1)",
                borderColor: "#ffc857",
                borderWidth: 1.8,
                shadowBlur: 12,
                shadowColor: "rgba(255, 200, 87, 0.55)"
              },
              data: [{ name: "京津鲁聚焦区", value: [117.1, 38.2] }]
            }
          ]
        },
        true
      );

      // 2. 右侧：京津鲁局部放大图（2.5D 立体浮雕 + 垂直全息光柱 + 无重叠引出标签）
      const jjlRegions = [
        {
          name: "河北省",
          itemStyle: {
            areaColor: "rgba(11, 34, 74, 0.24)",
            borderColor: "rgba(72, 168, 255, 0.14)",
            borderWidth: 0.7
          },
          emphasis: { disabled: true }
        },
        {
          name: "北京市",
          itemStyle: {
            areaColor: "#1f7cff",
            borderColor: "#78f4ff",
            borderWidth: 2,
            shadowBlur: 14,
            shadowColor: "rgba(0, 229, 255, 0.48)"
          }
        },
        {
          name: "天津市",
          itemStyle: {
            areaColor: "#de7b38",
            borderColor: "#ffd88a",
            borderWidth: 2,
            shadowBlur: 14,
            shadowColor: "rgba(255, 190, 92, 0.48)"
          }
        },
        {
          name: "山东省",
          itemStyle: {
            areaColor: "#0e8e7d",
            borderColor: "#54ffda",
            borderWidth: 2,
            shadowBlur: 16,
            shadowColor: "rgba(46, 229, 157, 0.42)"
          }
        }
      ];

      const recGroups = appConfig.recruitmentGroups || {};
      const sdCnt = recGroups.shandong?.count ?? recGroups.shandong?.schools?.length ?? 32;
      const bjCnt = recGroups.beijing?.count ?? recGroups.beijing?.schools?.length ?? 12;
      const tjCnt = recGroups.tianjin?.count ?? recGroups.tianjin?.schools?.length ?? 7;

      charts.recruitJjlZoom.setOption(
        {
          tooltip: {
            trigger: "item",
            backgroundColor: "rgba(6,22,54,0.94)",
            borderColor: "#ffc857",
            textStyle: { color: "#eef6ff", fontSize: 12 },
            formatter: (p) => {
              const mapCounts = {
                "北京市": { label: "北京", count: bjCnt, color: "#5ef2ff" },
                "天津市": { label: "天津", count: tjCnt, color: "#ffd27d" },
                "山东省": { label: "山东", count: sdCnt, color: "#48ffd4" }
              };
              const info = p.data?.count
                ? { label: p.data.name, count: p.data.count, color: "#ffd27d" }
                : mapCounts[p.name];
              if (!info) return "";
              return `<b style="color:${info.color}">${info.label}</b><br/>招募合作高校：<b>${info.count} 所</b><br/><span style="color:#8db3df;font-size:11px">点击同步筛选下方名录</span>`;
            }
          },
          geo: [
            // 底层 2.5D 立体投影厚度层
            {
              map: "jingjinlu",
              roam: false,
              zoom: 1.12,
              center: [117.35, 38.0],
              layoutCenter: ["50%", "52.2%"],
              layoutSize: "96%",
              silent: true,
              label: { show: false },
              itemStyle: {
                areaColor: "#061b42",
                borderColor: "rgba(0, 212, 255, 0.36)",
                borderWidth: 1.2,
                shadowColor: "rgba(0, 180, 255, 0.42)",
                shadowBlur: 18,
                shadowOffsetY: 8
              }
            },
            // 顶层发光主板块
            {
              map: "jingjinlu",
              roam: false,
              zoom: 1.12,
              center: [117.35, 38.0],
              layoutCenter: ["50%", "50%"],
              layoutSize: "96%",
              label: { show: false },
              itemStyle: {
                areaColor: "rgba(11, 34, 74, 0.28)",
                borderColor: "rgba(72, 168, 255, 0.16)",
                borderWidth: 0.8
              },
              regions: jjlRegions,
              emphasis: {
                label: { show: false },
                itemStyle: {
                  areaColor: "#2894ff",
                  borderColor: "#ffffff",
                  borderWidth: 2
                }
              }
            }
          ],
          series: [
            // 垂直全息光柱（展厅级 3D 锚点效果）
            {
              type: "scatter",
              coordinateSystem: "geo",
              geoIndex: 1,
              zlevel: 2,
              silent: true,
              symbol: "rect",
              symbolOffset: [0, "-50%"],
              data: [
                {
                  name: "北京光柱",
                  value: [116.4, 40.15],
                  symbolSize: [8, 42],
                  itemStyle: {
                    borderRadius: [4, 4, 0, 0],
                    color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                      { offset: 0, color: "rgba(110, 244, 255, 0.05)" },
                      { offset: 0.55, color: "rgba(110, 244, 255, 0.52)" },
                      { offset: 1, color: "rgba(255, 255, 255, 0.9)" }
                    ])
                  }
                },
                {
                  name: "天津光柱",
                  value: [117.35, 39.25],
                  symbolSize: [7, 32],
                  itemStyle: {
                    borderRadius: [4, 4, 0, 0],
                    color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                      { offset: 0, color: "rgba(255, 214, 133, 0.05)" },
                      { offset: 0.55, color: "rgba(255, 214, 133, 0.58)" },
                      { offset: 1, color: "rgba(255, 248, 224, 0.92)" }
                    ])
                  }
                },
                {
                  name: "山东光柱",
                  value: [118.1, 36.4],
                  symbolSize: [10, 56],
                  itemStyle: {
                    borderRadius: [5, 5, 0, 0],
                    color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                      { offset: 0, color: "rgba(255, 214, 107, 0.05)" },
                      { offset: 0.55, color: "rgba(255, 214, 107, 0.62)" },
                      { offset: 1, color: "rgba(255, 250, 226, 0.95)" }
                    ])
                  }
                }
              ]
            },
            // 脉冲底座信标 + 悬浮玻璃标签
            {
              type: "effectScatter",
              coordinateSystem: "geo",
              geoIndex: 1,
              zlevel: 3,
              rippleEffect: { brushType: "stroke", scale: 3.6, period: 3.6 },
              data: [
                {
                  name: "北京",
                  regionName: "北京市",
                  value: [116.4, 40.15, bjCnt],
                  count: bjCnt,
                  symbolSize: 12,
                  itemStyle: { color: "#78f4ff", shadowBlur: 12, shadowColor: "#78f4ff" },
                  label: {
                    show: true,
                    position: "left",
                    distance: 14,
                    formatter: `北京 · ${bjCnt}所`,
                    color: "#e6fbff",
                    fontWeight: 800,
                    fontSize: 12,
                    backgroundColor: "rgba(6, 28, 68, 0.92)",
                    borderColor: "#5ef2ff",
                    borderWidth: 1.2,
                    borderRadius: 6,
                    padding: [4, 9]
                  }
                },
                {
                  name: "天津",
                  regionName: "天津市",
                  value: [117.35, 39.25, tjCnt],
                  count: tjCnt,
                  symbolSize: 11,
                  itemStyle: { color: "#ffd88a", shadowBlur: 12, shadowColor: "#ffd88a" },
                  label: {
                    show: true,
                    position: "right",
                    distance: 14,
                    formatter: `天津 · ${tjCnt}所`,
                    color: "#fff3d6",
                    fontWeight: 800,
                    fontSize: 12,
                    backgroundColor: "rgba(42, 24, 10, 0.9)",
                    borderColor: "#ffd27d",
                    borderWidth: 1.2,
                    borderRadius: 6,
                    padding: [4, 9]
                  }
                },
                {
                  name: "山东",
                  regionName: "山东省",
                  value: [118.1, 36.4, sdCnt],
                  count: sdCnt,
                  symbolSize: 15,
                  itemStyle: { color: "#ffe28a", shadowBlur: 14, shadowColor: "#ffe28a" },
                  label: {
                    show: true,
                    position: "bottom",
                    distance: 12,
                    formatter: `山东 · ${sdCnt}所`,
                    color: "#e3fff8",
                    fontWeight: 800,
                    fontSize: 12.5,
                    backgroundColor: "rgba(6, 38, 42, 0.92)",
                    borderColor: "#48ffd4",
                    borderWidth: 1.2,
                    borderRadius: 6,
                    padding: [4, 10]
                  }
                }
              ]
            }
          ]
        },
        true
      );

      requestAnimationFrame(() => {
        charts.recruitChinaMini?.resize();
        charts.recruitJjlZoom?.resize();
      });
    } else {
      if (!charts.recruitSdChart) return;
      // 山东 10 城细化分布图
      const sdRegions = appConfig.shandongCities.map((c) => ({
        name: c.city,
        itemStyle: {
          areaColor:
            c.shortName === "济南"
              ? "rgba(255, 200, 87, 0.48)"
              : c.shortName === "青岛"
              ? "rgba(0, 229, 255, 0.4)"
              : "rgba(38, 126, 232, 0.46)",
          borderColor: c.shortName === "济南" ? "#ffd36e" : "#5ee7ff",
          borderWidth: 1.4
        }
      }));

      charts.recruitSdChart.setOption(
        {
          tooltip: {
            trigger: "item",
            backgroundColor: "rgba(6,22,54,0.94)",
            borderColor: "#00e5ff",
            textStyle: { color: "#eef6ff", fontSize: 12 },
            formatter: (p) => {
              const d = p.data;
              if (!d || !d.schools) return "";
              return `<b style="color:#ffd36e">${d.name} · ${d.schools.length} 所高校</b><br/>${d.schools.slice(0, 5).join("、")}${d.schools.length > 5 ? " 等" : ""}`;
            }
          },
          geo: {
            map: "shandong",
            roam: false,
            zoom: 1.15,
            label: { show: false },
            itemStyle: {
              areaColor: "#0d2a5c",
              borderColor: "rgba(72, 185, 255, 0.45)",
              borderWidth: 1.1
            },
            regions: sdRegions,
            emphasis: {
              label: { show: false },
              itemStyle: { areaColor: "rgba(0, 200, 255, 0.45)" }
            }
          },
          series: [
            {
              type: "effectScatter",
              coordinateSystem: "geo",
              rippleEffect: { brushType: "stroke", scale: 3 },
              symbolSize: (val) => Math.max(9, Math.min(20, 7 + val[2] * 1.1)),
              label: {
                show: true,
                position: "top",
                distance: 5,
                formatter: (p) => `${p.data.name} ${p.data.schools.length}`,
                color: "#ffffff",
                fontSize: 11,
                fontWeight: 700,
                backgroundColor: "rgba(6,22,52,0.82)",
                borderColor: "rgba(255,200,87,0.5)",
                borderWidth: 1,
                borderRadius: 4,
                padding: [2, 5]
              },
              data: appConfig.shandongCities.map((c) => ({
                name: c.shortName,
                value: [c.coords[0], c.coords[1], c.schools.length],
                schools: c.schools,
                itemStyle: { color: c.shortName === "济南" ? "#ffc857" : "#00e5ff" }
              }))
            }
          ]
        },
        true
      );
      requestAnimationFrame(() => charts.recruitSdChart?.resize());
    }
  }

  // ==================== 可视化数据管理弹窗 ====================
  function initEditorModal() {
    document.getElementById("btnCloseEditor").addEventListener("click", closeEditorModal);
    document.getElementById("editorModal").addEventListener("click", (e) => {
      if (e.target.id === "editorModal") closeEditorModal();
    });

    document.getElementById("btnAddNode").addEventListener("click", () => {
      const id = `node_${Date.now()}`;
      const newNode = {
        id,
        name: "新城市",
        province: "河南省",
        cityLabel: "新城市 · 赋能协作节点",
        level: "hub",
        coords: [113.62, 34.75],
        phdCount: 8,
        masterCount: 18,
        teacherCount: 10,
        studentCount: 120,
        universities: ["合作高校示例大学"],
        advantages: [
          { title: "硕博导师联合科研带教", desc: "课题组实战带教与论文竞赛辅导" }
        ],
        highlightTag: "新增拓展节点",
        summary: "请在此补充该城市节点的核心资源与服务定位。"
      };
      appConfig.nodes.push(newNode);
      state.editorNodeId = id;
      renderEditorSidebar();
      fillEditorForm(newNode);
      showToast("已新增节点，填写后请点击「保存并刷新大屏」");
    });

    document.getElementById("btnSaveNode").addEventListener("click", saveCurrentEditorForm);
    document.getElementById("btnDeleteNode").addEventListener("click", deleteCurrentEditorNode);
    document.getElementById("btnResetDefault").addEventListener("click", resetAllToDefault);
    document.getElementById("btnExportConfig").addEventListener("click", exportConfigJsFile);
  }

  function openEditorModal(targetNodeId) {
    state.editorNodeId = targetNodeId || appConfig.nodes[0]?.id;
    document.getElementById("editMainTitle").value = appConfig.brand.title || "";
    renderEditorSidebar();
    const node = appConfig.nodes.find((n) => n.id === state.editorNodeId) || appConfig.nodes[0];
    if (node) fillEditorForm(node);

    const modal = document.getElementById("editorModal");
    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");
  }

  function closeEditorModal() {
    const modal = document.getElementById("editorModal");
    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
  }

  function renderEditorSidebar() {
    const listEl = document.getElementById("editorNodeList");
    listEl.innerHTML = appConfig.nodes
      .map(
        (n) => `
        <div class="en-item ${n.id === state.editorNodeId ? "active" : ""}" data-id="${escapeHtml(n.id)}">
          <span><span class="node-dot-inline ${n.level === "core" ? "core" : "hub"}"></span>${escapeHtml(n.name)}</span>
          <span style="font-size:11px;color:#8db3df;">${n.phdCount}博/${n.masterCount}硕</span>
        </div>`
      )
      .join("");

    listEl.querySelectorAll(".en-item").forEach((item) => {
      item.addEventListener("click", () => {
        state.editorNodeId = item.dataset.id;
        renderEditorSidebar();
        const node = appConfig.nodes.find((n) => n.id === state.editorNodeId);
        if (node) fillEditorForm(node);
      });
    });
  }

  function fillEditorForm(node) {
    document.getElementById("fName").value = node.name || "";
    document.getElementById("fProvince").value = node.province || "";
    document.getElementById("fCityLabel").value = node.cityLabel || "";
    document.getElementById("fLevel").value = node.level || "hub";
    document.getElementById("fHighlightTag").value = node.highlightTag || "";
    document.getElementById("fCoords").value = Array.isArray(node.coords) ? node.coords.join(", ") : "";
    document.getElementById("fSummary").value = node.summary || "";
    document.getElementById("fPhd").value = node.phdCount ?? 0;
    document.getElementById("fMaster").value = node.masterCount ?? 0;
    document.getElementById("fTeacher").value = node.teacherCount ?? 0;
    document.getElementById("fStudent").value = node.studentCount ?? 0;
    document.getElementById("fUniversities").value = (node.universities || []).join("\n");
    document.getElementById("fAdvantages").value = (node.advantages || [])
      .map((a) => `${a.title}｜${a.desc}`)
      .join("\n");
  }

  function saveCurrentEditorForm() {
    const newTitle = document.getElementById("editMainTitle").value.trim();
    if (newTitle) appConfig.brand.title = newTitle;

    const node = appConfig.nodes.find((n) => n.id === state.editorNodeId);
    if (!node) return;

    const coordParts = document
      .getElementById("fCoords")
      .value.split(/[,，\s]+/)
      .map(Number)
      .filter((v) => !Number.isNaN(v));

    node.name = document.getElementById("fName").value.trim() || node.name;
    node.province = document.getElementById("fProvince").value.trim() || node.province;
    node.cityLabel = document.getElementById("fCityLabel").value.trim() || `${node.name} · 赋能中心`;
    node.level = document.getElementById("fLevel").value;
    node.highlightTag = document.getElementById("fHighlightTag").value.trim();
    if (coordParts.length >= 2) node.coords = [coordParts[0], coordParts[1]];
    node.summary = document.getElementById("fSummary").value.trim();
    node.phdCount = Math.max(0, parseInt(document.getElementById("fPhd").value, 10) || 0);
    node.masterCount = Math.max(0, parseInt(document.getElementById("fMaster").value, 10) || 0);
    node.teacherCount = Math.max(0, parseInt(document.getElementById("fTeacher").value, 10) || 0);
    node.studentCount = Math.max(0, parseInt(document.getElementById("fStudent").value, 10) || 0);

    node.universities = document
      .getElementById("fUniversities")
      .value.split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);

    node.advantages = document
      .getElementById("fAdvantages")
      .value.split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const parts = line.split(/[｜|]/);
        return {
          title: (parts[0] || "").trim(),
          desc: (parts.slice(1).join("｜") || "").trim()
        };
      });

    saveConfigToLocal();
    refreshAllTab1();
    renderEditorSidebar();
    if (state.selectedNodeId === node.id) {
      populateDetailCard(node);
    }
    showToast(`已保存「${node.name}」并同步刷新大屏`);
  }

  function deleteCurrentEditorNode() {
    if (appConfig.nodes.length <= 1) {
      showToast("至少保留一个地图节点");
      return;
    }
    const idx = appConfig.nodes.findIndex((n) => n.id === state.editorNodeId);
    if (idx === -1) return;
    const removed = appConfig.nodes.splice(idx, 1)[0];
    if (state.selectedNodeId === removed.id) closeDetailCard();
    state.editorNodeId = appConfig.nodes[0].id;
    saveConfigToLocal();
    refreshAllTab1();
    renderEditorSidebar();
    fillEditorForm(appConfig.nodes[0]);
    showToast(`已删除节点「${removed.name}」`);
  }

  function resetAllToDefault() {
    localStorage.removeItem(STORAGE_KEY);
    appConfig = deepClone(window.DASHBOARD_DEFAULT_CONFIG);
    state.editorNodeId = appConfig.nodes[0].id;
    refreshAllTab1();
    renderEditorSidebar();
    fillEditorForm(appConfig.nodes[0]);
    if (state.selectedNodeId) {
      const cur = appConfig.nodes.find((n) => n.id === state.selectedNodeId);
      if (cur) populateDetailCard(cur);
    }
    showToast("已恢复默认配置文件数据");
  }

  function exportConfigJsFile() {
    const content =
      "/**\n * 明德启善 · 全国人才与赋能网络大屏配置文件（由大屏数据管理导出）\n */\nwindow.DASHBOARD_DEFAULT_CONFIG = " +
      JSON.stringify(appConfig, null, 2) +
      ";\n";
    const blob = new Blob([content], { type: "application/javascript;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "config.js";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast("已导出 config.js，替换 data/config.js 即可永久生效");
  }

  function refreshAllTab1() {
    renderBrandAndSummary();
    renderNodeLists();
    renderChinaMap();
    renderStructureDonut();
  }

  // ==================== 启动入口 ====================
  function bootstrap() {
    updateScreenScale();
    initMobileGestureControls();
    initClock();
    initHeaderControls();
    initDetailCardControls();
    initEditorModal();

    renderBrandAndSummary();
    renderNodeLists();
    initChinaMapChart();
    initLeftTrendChart();
    initStructureDonutChart();
    initRightDualCharts();
    initEcoPlatformView();

    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("orientationchange", handleViewportChange);
    document.addEventListener("fullscreenchange", handleViewportChange);
    document.addEventListener("webkitfullscreenchange", handleViewportChange);
    window.visualViewport?.addEventListener("resize", handleViewportChange);

    try {
      if (state.isRotated && !sessionStorage.getItem("mingde_mobile_hint_shown")) {
        sessionStorage.setItem("mingde_mobile_hint_shown", "1");
        setTimeout(() => showToast("已自动横屏 · 支持双指放大与拖动"), 600);
      }
    } catch (e) {
      // 忽略隐私模式 sessionStorage 限制
    }
  }

  document.addEventListener("DOMContentLoaded", bootstrap);
})();
