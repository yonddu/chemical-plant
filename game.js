"use strict";

const $ = (selector) => document.querySelector(selector);
const all = (selector) => [...document.querySelectorAll(selector)];
const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const capacities = [100, 175, 195];
const tankFloors = ["5층 1차 탱크", "4층 2차 탱크", "2층 혼합 탱크"];
const fullTankLimit = 10;
const minimumFlow = 3;
const goalTime = 12;
const secondTarget = 0.30;
const targetConcentration = 0.20;
const concentrationTolerance = 0.05;
const explosionMargin = 0.10;
const explosionDuration = 1.1;
const minimumPassingFilters = [2, 1];
const filterReplacementThreshold = 0.5;
const bankNodes = all(".bank");
const roofCanvas = $("#roofArt");
const prepCanvas = $("#plantArt");
const secondCanvas = $("#secondArt");
const mixCanvas = $("#mixArt");
const yardCanvas = $("#yardArt");
const tankerCapacity = 22;
const instructions = $("#instructions");
const startGuide = $("#startGuide");
const lesson = $("#lesson");
const result = $("#result");
const replacement = $("#replacement");
const valveButtons = all("[data-valve]");
const valvePanel = $("#valvePanel");
const valveRange = $("#valveRange");
const valveTitle = $("#valveTitle");
const liveOpening = $("#liveOpening");
const branchColumns = [130, 240, 350];
let ctx;
let state;
let selectedValve;
let filterSwipe;
let replacementDrag;
let guideEnabled = false;
let guideStep = 0;
let guidedTarget = null;
let presentedStep = -1;

function createBank() {
  return { started: false, filters: [0, 1, 2].map((index) => ({
    inlet: index < 2 ? 1 : 0, outlet: index < 2 ? 1 : 0,
    clog: 0, flow: 0, flash: 0, serviced: false
  })) };
}
function reset() {
  cancelReplacementDrag();
  closeValvePanel();
  guideStep = 0;
  presentedStep = -1;
  setGuidedTarget(null);
  state = {
    openings: [0, 0, 0, 0, 0, 0], contents: [0, 0, 0], flow: [0, 0, 0, 0, 0, 0],
    banks: [createBank(), createBank()], secondRed: 0, mixRed: 0, mixPurple: 0, time: 0,
    primed: false, mixReady: false, supplyTime: 0,
    replaceTool: false, tip: "", tipUntil: 0, outcome: "", cause: "", explosion: null, floodFailure: null,
    floods: capacities.map(() => ({ depth: 0, fullTime: 0, response: 0, clearing: 0, spilling: false })),
    yard: {
      phase: "idle", clock: 0, stock: 0, load: 0, x: 535, pause: 0, loading: 0,
      qualified: 0, production: 0, productFlow: 0, wasteFlow: 0, wasteVolume: 0,
      pendingProduct: 0, pendingWaste: 0, worker: 0, diverter: 0
    }
  };
  if (result.open) result.close();
  updateUI();
  draw();
}
function connectValve(button, getOpening, setOpening, compact = false) {
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-controls", "valvePanel");
  button.setAttribute("aria-expanded", "false");
  button.addEventListener("click", () => {
    if (state.outcome) return;
    if (selectedValve?.button === button) return closeValvePanel(true);
    closeValvePanel();
    selectedValve = { button, getOpening, setOpening, compact };
    valvePanel.classList.toggle("compact", compact);
    button.setAttribute("aria-expanded", "true");
    setText(valveTitle, button.getAttribute("aria-label"));
    valveRange.value = Math.round(getOpening() * 100);
    valvePanel.hidden = false;
    updateValvePanel();
    valveRange.focus({ preventScroll: true });
  });
}
function closeValvePanel(restoreFocus = false) {
  if (!selectedValve) return;
  const { button } = selectedValve;
  selectedValve = null;
  filterSwipe = null;
  valvePanel.hidden = true;
  button.setAttribute("aria-expanded", "false");
  if (restoreFocus) button.focus({ preventScroll: true });
}
function updateValvePanel() {
  if (!selectedValve) return;
  const format = selectedValve.compact ? valveStatus : pct;
  const opening = selectedValve.getOpening();
  const display = format(opening);
  setText(liveOpening, display);
  valveRange.setAttribute("aria-valuetext", display);
  valveRange.style.setProperty("--setting", pct(opening));
  const measurement = guidedTarget === selectedValve.button ? activeGuide?.measurement : null;
  valveGuideHint.hidden = !measurement;
  if (measurement) setText(valveGuideHint, measurement);
}
function setValveOpening(percent) {
  if (!selectedValve || state.outcome) return;
  valveRange.value = percent;
  selectedValve.setOpening(percent / 100);
  updateValvePanel();
}
valveRange.addEventListener("input", () => {
  if (!selectedValve) return;
  const value = Number(valveRange.value);
  setValveOpening(selectedValve.compact ? (value >= 50 ? 100 : 0) : value);
});
valveRange.addEventListener("pointerdown", (event) => {
  if (!selectedValve?.compact || !event.isPrimary || event.button !== 0) return;
  event.preventDefault();
  filterSwipe = { id: event.pointerId, x: event.clientX, y: event.clientY };
  valveRange.setPointerCapture(event.pointerId);
  valveRange.focus({ preventScroll: true });
});
valveRange.addEventListener("pointerup", (event) => {
  if (filterSwipe?.id !== event.pointerId) return;
  const dx = event.clientX - filterSwipe.x;
  const dy = event.clientY - filterSwipe.y;
  filterSwipe = null;
  if (Math.abs(dy) >= 8 && Math.abs(dy) > Math.abs(dx)) return;
  const slider = valveRange.getBoundingClientRect();
  const opening = Math.abs(dx) >= 8 ? dx > 0 : event.clientX >= slider.left + slider.width / 2;
  setValveOpening(opening ? 100 : 0);
});
["pointercancel", "lostpointercapture"].forEach((type) => valveRange.addEventListener(type, (event) => {
  if (filterSwipe?.id === event.pointerId) filterSwipe = null;
}));
valveRange.addEventListener("keydown", (event) => {
  if (!selectedValve?.compact) return;
  const keys = { ArrowLeft: 0, ArrowDown: 0, Home: 0, ArrowRight: 100, ArrowUp: 100, End: 100 };
  if (!Object.hasOwn(keys, event.key)) return;
  event.preventDefault();
  setValveOpening(keys[event.key]);
});
valveRange.addEventListener("wheel", (event) => {
  if (!selectedValve || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
  event.preventDefault();
  const direction = Math.sign(event.deltaX);
  const value = selectedValve.compact ? (direction > 0 ? 100 : 0) : clamp(Number(valveRange.value) + direction * 2, 0, 100);
  setValveOpening(value);
}, { passive: false });
$("#closeValve").addEventListener("click", () => closeValvePanel(true));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && selectedValve && !instructions.open) closeValvePanel(true);
});
valveButtons.forEach((button, index) => connectValve(button,
  () => state.openings[index],
  (value) => { state.openings[index] = value; }
));
function tip(message) {
  state.tip = message;
  state.tipUntil = state.time + 4;
}
function valveStatus(opening) {
  return opening > 0 ? "열림" : "닫힘";
}
function concentration(mass, volume) {
  return volume > 0 ? clamp(mass / volume) : 0;
}
function secondConcentration() {
  return concentration(state.secondRed, state.contents[1]);
}
function mixtureConcentration() {
  return concentration(state.mixPurple, state.contents[2]);
}
function isTargetConcentration(fraction, target) {
  return Math.abs(fraction - target) <= concentrationTolerance + Number.EPSILON;
}
function updateConcentrationNotice(notice, volume, current, target, valve, range) {
  if (!notice) return;
  const needsAdjustment = !state.outcome && volume > 0 && !isTargetConcentration(current, target);
  notice.hidden = !needsAdjustment;
  if (needsAdjustment) {
    const adjustment = current < target ? `농도가 낮습니다. ${valve} 밸브를 더 여세요.` : `농도가 높습니다. ${valve} 개도를 줄이세요.`;
    setText(notice, `정상 제품 범위 ${range} · ${adjustment}`);
  }
}
function isPassing(filter) {
  return filter.inlet && filter.outlet && filter.clog < 1;
}
function replaceFilter(bankIndex, index, dropped = false) {
  if (state.outcome) return;
  const filter = state.banks[bankIndex].filters[index];
  if (!dropped && !state.replaceTool) {
    tip("오른쪽 가운데 필터 아이콘을 이 필터 위로 끌어다 놓으세요.");
  } else if (filter.inlet || filter.outlet) {
    tip("교체할 필터는 입구와 출구 밸브를 모두 닫아야 합니다.");
  } else if (filter.clog === 0) {
    tip("이 필터는 깨끗합니다.");
  } else {
    state.replaceTool = false;
    filter.serviced ||= filter.clog >= 0.15;
    filter.clog = 0;
    filter.flash = state.time + 0.8;
    tip("필터 교체 완료. 양쪽 밸브를 열어 다시 투입하세요.");
  }
}
function makeBankControls(root, bankIndex) {
  const scene = root.querySelector(".scene");
  const label = bankIndex === 0 ? "A" : "B";
  const rows = branchColumns.map((x, index) => {
    const id = label + (index + 1);
    const button = (classes, x, yPos, name) => {
      const element = document.createElement("button");
      element.type = "button";
      element.className = classes;
      place(element, x, yPos);
      element.setAttribute("aria-label", name);
      element.append(document.createElement("span"));
      scene.append(element);
      return element;
    };
    const inlet = button("branch-valve", x, 33, id + " 입구 밸브");
    const outlet = button("branch-valve", x, 83, id + " 출구 밸브");
    const filter = button("filter-unit", x, 57, id + " 필터 교체");
    const unit = () => state.banks[bankIndex].filters[index];
    for (const [control, side] of [[inlet, "inlet"], [outlet, "outlet"]]) {
      connectValve(control, () => unit()[side], (value) => {
        unit()[side] = value;
      }, true);
    }
    filter.dataset.bankIndex = bankIndex;
    filter.dataset.filterIndex = index;
    const warning = document.createElement("span");
    warning.className = "filter-warning";
    warning.textContent = "교체 필요";
    warning.hidden = true;
    filter.append(warning);
    filter.addEventListener("click", () => replaceFilter(bankIndex, index));
    return { id, inlet, outlet, filter, warning };
  });
  return {
    rows,
    count: root.querySelector(".bank-count"),
    canvas: scene.querySelector("canvas")
  };
}
function place(element, x, y) {
  element.style.setProperty("--x", x / 480 * 100);
  element.style.setProperty("--y", y / 116 * 100);
}
const bankUI = bankNodes.map(makeBankControls);
const guideActions = $("#guideActions");
const valveGuideHint = $("#valveGuideHint");
startGuide.addEventListener("close", () => {
  guideEnabled = startGuide.returnValue !== "free";
  updateUI();
});
$("#skipGuide").addEventListener("click", () => {
  guideEnabled = false;
  updateUI();
});
$("#showGuideTarget").addEventListener("click", () => {
  if (activeGuide) presentLesson(activeGuide);
});
lesson.addEventListener("close", () => {
  if (guidedTarget && guideEnabled && !state.outcome) {
    if (guidedTarget !== replacement) guidedTarget.scrollIntoView({ block: "center" });
    guidedTarget.focus({ preventScroll: true });
  }
});
const replacementGhost = document.createElement("div");
replacementGhost.className = "filter-ghost";
replacementGhost.hidden = true;
replacementGhost.setAttribute("aria-hidden", "true");
replacementGhost.append(replacement.querySelector(".cartridge").cloneNode(true));
document.body.append(replacementGhost);

function positionReplacementDrag(event) {
  const target = document.elementFromPoint(event.clientX, event.clientY)?.closest(".filter-unit");
  if (replacementDrag.target !== target) {
    replacementDrag.target?.classList.remove("drop-target");
    target?.classList.add("drop-target");
    replacementDrag.target = target;
  }
  replacementGhost.style.transform = `translate(${event.clientX}px, ${event.clientY}px) translate(-50%, -50%)`;
}
function cancelReplacementDrag() {
  if (!replacementDrag) return;
  const { pointerId, target } = replacementDrag;
  replacementDrag = undefined;
  replacementGhost.hidden = true;
  target?.classList.remove("drop-target");
  document.body.classList.remove("filter-dragging");
  if (replacement.hasPointerCapture(pointerId)) replacement.releasePointerCapture(pointerId);
}
replacement.addEventListener("pointerdown", (event) => {
  if (!event.isPrimary || event.button !== 0 || state.outcome || replacementDrag) return;
  event.preventDefault();
  closeValvePanel();
  replacementDrag = { pointerId: event.pointerId };
  replacement.setPointerCapture(event.pointerId);
  replacementGhost.hidden = false;
  document.body.classList.add("filter-dragging");
  positionReplacementDrag(event);
});
replacement.addEventListener("pointermove", (event) => {
  if (replacementDrag?.pointerId === event.pointerId) positionReplacementDrag(event);
});
replacement.addEventListener("pointerup", (event) => {
  if (replacementDrag?.pointerId !== event.pointerId) return;
  positionReplacementDrag(event);
  const target = replacementDrag.target;
  cancelReplacementDrag();
  if (target) replaceFilter(Number(target.dataset.bankIndex), Number(target.dataset.filterIndex), true);
  else if (!state.outcome) tip("교체할 필터 본체 위에 아이콘을 놓으세요.");
});
for (const type of ["pointercancel", "lostpointercapture"]) {
  replacement.addEventListener(type, (event) => {
    if (replacementDrag?.pointerId === event.pointerId) cancelReplacementDrag();
  });
}
replacement.addEventListener("click", (event) => {
  if (event.detail !== 0 || state.outcome) return;
  closeValvePanel();
  state.replaceTool = !state.replaceTool;
  if (state.replaceTool) tip("앞뒤 밸브를 모두 닫은 필터에서 Enter를 누르세요.");
});
$("#help").addEventListener("click", () => { closeValvePanel(); instructions.showModal(); });
$("#closeHelp").addEventListener("click", () => instructions.close());
$("#confirmHelp").addEventListener("click", () => instructions.close());
for (const button of [$("#reset"), $("#retry")]) {
  button.addEventListener("click", () => {
    reset();
    window.scrollTo(0, 0);
  });
}
result.addEventListener("cancel", (event) => event.preventDefault());

function runBank(bank, opening, volume, capacity, dt) {
  const head = Math.sqrt(volume / capacity);
  const conductance = bank.filters.map((filter) =>
    isPassing(filter) ? Math.min(filter.inlet, filter.outlet) * Math.pow(1 - filter.clog, 1.35) : 0
  );
  const demand = conductance.map((value) => opening * head * 8.1 * value);
  const total = demand.reduce((sum, value) => sum + value, 0);
  const out = Math.min(total, volume / dt);
  bank.filters.forEach((filter, i) => {
    filter.flow = total > 0 ? demand[i] * out / total : 0;
    if (filter.flow > 0) {
      const base = 0.007 + Math.min(0.016, filter.flow * 0.0038);
      filter.clog = clamp(filter.clog + base * [1.28, 1, 0.87][i] * dt);
    }
  });
  bank.started ||= out > 0;
  return out;
}
function finish(outcome, cause) {
  cancelReplacementDrag();
  state.outcome = outcome;
  state.cause = cause;
  state.replaceTool = false;
  closeValvePanel();
}
function checkTankExplosion() {
  const tanks = [
    { name: "2차 탱크", tank: 1, fraction: secondConcentration(), target: secondTarget },
    { name: "혼합 탱크", tank: 2, fraction: mixtureConcentration(), target: targetConcentration }
  ];
  const overloaded = tanks.find(({ fraction, target }) => fraction > target + explosionMargin + Number.EPSILON);
  if (!overloaded) return false;
  state.explosion = { tank: overloaded.tank, elapsed: 0, revealed: false };
  finish("lost", `${overloaded.name} 농도가 ${pct(overloaded.target + explosionMargin)}를 초과해 폭발했습니다.`);
  return true;
}
function advanceYard(dt, supply, qualified) {
  const yard = state.yard;
  yard.clock += dt;
  yard.qualified = qualified ? supply : 0;
  yard.pendingProduct += yard.qualified * dt;
  yard.pendingWaste += (supply - yard.qualified) * dt;

  const needsWasteRoute = yard.pendingWaste > 0;
  yard.worker = clamp(yard.worker + (needsWasteRoute || yard.diverter > 0 ? 1 : -1) * dt * 1.8);
  if (yard.worker === 1) {
    yard.diverter = clamp(yard.diverter + (needsWasteRoute ? 1 : -1) * dt * 2.7);
  }
  const loadIntoStorage = yard.diverter === 0 ? Math.min(yard.pendingProduct, 18 * dt) : 0;
  const drainToWaste = yard.diverter === 1 ? Math.min(yard.pendingWaste, 26 * dt) : 0;
  yard.pendingProduct -= loadIntoStorage;
  yard.pendingWaste -= drainToWaste;
  yard.stock += loadIntoStorage;
  yard.production += loadIntoStorage;
  yard.wasteVolume += drainToWaste;
  yard.productFlow = loadIntoStorage / dt;
  yard.wasteFlow = drainToWaste / dt;
  yard.loading = 0;
  switch (yard.phase) {
    case "idle":
      if (yard.stock > 0) yard.phase = "arrive";
      break;
    case "arrive":
      yard.x = Math.max(240, yard.x - dt * 112);
      if (yard.x === 240) yard.phase = "load";
      break;
    case "load": {
      const loaded = Math.min(yard.stock, 14 * dt, tankerCapacity - yard.load);
      yard.loading = loaded / dt;
      yard.stock -= loaded;
      yard.load += loaded;
      if (yard.load >= tankerCapacity - 0.0001) yard.phase = "depart";
      break;
    }
    case "depart":
      yard.x -= dt * 133;
      if (yard.x < -50) {
        yard.phase = "gap";
        yard.pause = 1.25;
      }
      break;
    case "gap":
      yard.pause -= dt;
      if (yard.pause <= 0 && (yard.productFlow > 0 || yard.stock >= tankerCapacity)) {
        yard.x = 535;
        yard.load = 0;
        yard.phase = "arrive";
      }
      break;
  }
}
function updateFlooding(volumes, dt) {
  state.floods.forEach((flood, index) => {
    const excess = Math.max(0, volumes[index] - capacities[index]);
    flood.spilling = excess > 0;
    flood.fullTime = volumes[index] >= capacities[index] ? flood.fullTime + dt : 0;
    if (flood.spilling) {
      flood.depth = clamp(flood.depth + excess / 85);
      flood.clearing = 2.2;
    } else {
      flood.clearing = Math.max(0, flood.clearing - dt);
      if (flood.response >= 1.3) flood.depth = Math.max(0, flood.depth - dt * 0.12);
    }
    flood.response = flood.depth > 0 || flood.clearing > 0 ? flood.response + dt : 0;
  });
  const failedTank = state.floods.findIndex((flood) => flood.fullTime + 1e-8 >= fullTankLimit);
  if (failedTank < 0) return false;
  state.floodFailure = failedTank;
  finish("lost", `${tankFloors[failedTank]} 수위가 100%인 상태로 ${fullTankLimit}초가 지나 침수되었습니다.`);
  return true;
}
function simulate(dt) {
  if (state.outcome || instructions.open || startGuide.open || lesson.open) return;
  state.time += dt;
  const [a, b, c, d, e, f] = state.openings;
  const [v1, v2, v3] = state.contents;
  const pressure = 11.2 + 2.45 * Math.sin(state.time * 0.51) + 1.35 * Math.sin(state.time * 1.37);
  const inlet = a * pressure;
  const transfer = Math.min(b * 13 * Math.sqrt(v1 / capacities[0]), v1 / dt);
  state.primed ||= transfer > 0;
  const redFeed = state.primed ? c * 6.5 : 0;
  const [prefilter, final] = state.banks;
  const toMix = runBank(prefilter, d, v2, capacities[1], dt);
  const additive = e * 7.2;
  const toField = runBank(final, f, v3, capacities[2], dt);
  const qualified = isTargetConcentration(secondConcentration(), secondTarget) &&
    isTargetConcentration(mixtureConcentration(), targetConcentration);
  state.flow = [inlet, transfer, redFeed, toMix, additive, toField];
  const secondVolume = v2 + (transfer + redFeed - toMix) * dt;
  const mixVolume = v3 + (toMix + additive - toField) * dt;
  const transferredRed = secondConcentration() * toMix * dt;
  const mixRetained = v3 > 0 ? clamp(1 - toField * dt / v3) : 0;
  const secondOverflow = secondVolume > capacities[1] ? capacities[1] / secondVolume : 1;
  const mixOverflow = mixVolume > capacities[2] ? capacities[2] / mixVolume : 1;
  state.secondRed = Math.max(0, state.secondRed - transferredRed + redFeed * dt) * secondOverflow;
  state.mixRed = (state.mixRed * mixRetained + transferredRed) * mixOverflow;
  state.mixPurple = (state.mixPurple * mixRetained + additive * dt) * mixOverflow;
  const volumes = [v1 + (inlet - transfer) * dt, secondVolume, mixVolume];
  state.contents = volumes.map((volume, i) => clamp(volume, 0, capacities[i]));
  state.mixReady ||= v3 >= capacities[2] * 0.25;
  if (checkTankExplosion() || updateFlooding(volumes, dt)) return;
  advanceYard(dt, toField, qualified);

  if (prefilter.started && prefilter.filters.filter(isPassing).length < minimumPassingFilters[0]) {
    finish("lost", "전처리 필터 통기 라인이 2개 미만입니다. 예비 라인을 먼저 여세요.");
    return;
  }
  if (!final.started) return;
  if (toField === 0 && final.filters.some(isPassing)) {
    finish("lost", "현장 공급 유량이 끊겼습니다.");
    return;
  }
  if (qualified && state.yard.productFlow >= minimumFlow && final.filters.some((filter) => filter.serviced && isPassing(filter))) {
    state.supplyTime = Math.min(goalTime, state.supplyTime + dt);
    if (state.supplyTime === goalTime) finish("won", "최종 필터 교체 후 2차·혼합 탱크의 목표 농도와 현장 공급을 12초 동안 유지했습니다.");
  } else state.supplyTime = 0;
}

const levelLabels = [$("#level1"), $("#level2"), $("#level3")];
const openingLabels = all("[data-opening]");
const concentrationValue = $("#concentration");
const secondConcentrationValue = $("#secondConcentration");
const online = $("#online");
const missionTitle = $("#missionTitle");
const missionHint = $("#missionHint");
const floorBeams = all(".tower .plant-head");
const tankIndicators = [0, 1, 3].map((i) => floorBeams[i].lastElementChild);
const inletScene = prepCanvas.parentElement;
const additiveScene = mixCanvas.parentElement;
const redScene = secondCanvas.parentElement;
const pct = (value) => Math.round(value * 100) + "%";
function setText(node, value) {
  if (node.textContent !== value) node.textContent = value;
}
let activeGuide = null;
const filterGuideRows = bankUI[1].rows;

function concentrationGuide(index, tankLabel, target, current, baseFlow, feedLimit) {
  const correctedFraction = clamp(target + (target - current) * 0.8, 0, target + 0.08);
  const suggested = clamp(baseFlow * correctedFraction / (1 - correctedFraction) / feedLimit);
  return {
    target: valveButtons[index],
    correction: Math.abs(state.openings[index] - suggested),
    measurement: `농도 ${(current * 100).toFixed(1)}% · 목표 ${pct(target)} · 권장 개도 ${pct(suggested)}`,
    title: `${tankLabel} 농도 ${pct(target)} 맞추기`,
    hint: `현재 ${(current * 100).toFixed(1)}% · V0${index + 1}를 ${pct(suggested)} 근처로 조절하고 농도 변화를 보세요.`
  };
}
function filterGuideStep(index, side, open, title) {
  const row = filterGuideRows[index];
  const sideName = side === "inlet" ? "입구" : "출구";
  return {
    target: row[side],
    title,
    hint: `${row.id} ${sideName} 밸브를 누르고 슬라이더를 ${open ? "오른쪽으로 밀어 여세요." : "왼쪽으로 밀어 닫으세요."}`,
    done: () => Boolean(state.banks[1].filters[index][side]) === open
  };
}
function guideForCurrentState() {
  if (!guideEnabled || state.outcome || startGuide.open) return null;
  const filter = state.banks[1].filters[0];
  const red = concentrationGuide(2, "2차 탱크", secondTarget, secondConcentration(), state.flow[1], 6.5);
  const purple = concentrationGuide(4, "혼합 탱크", targetConcentration, mixtureConcentration(), state.flow[3], 7.2);
  const redReady = isTargetConcentration(secondConcentration(), secondTarget);
  const purpleReady = isTargetConcentration(mixtureConcentration(), targetConcentration);
  const steps = [
    { target: valveButtons[0], title: "V01로 1차 탱크 채우기", hint: "5층 V01을 누르고 개도를 45% 정도로 열어 수위가 20%에 도달할 때까지 기다리세요.", done: () => state.openings[0] >= 0.35 && state.contents[0] >= 20 },
    { target: valveButtons[1], title: "V02로 2차 탱크에 보내기", hint: "1차 탱크 아래 V02를 50% 정도 열어 2차 탱크 수위가 12%가 될 때까지 채우세요.", done: () => state.openings[1] >= 0.4 && state.contents[1] >= capacities[1] * 0.12 },
    { ...red, done: () => redReady },
    { target: valveButtons[3], title: "V04로 전처리 필터 통과시키기", hint: "2차 탱크 아래 V04를 75% 정도 열어 혼합 탱크 수위를 15%까지 채우세요.", done: () => state.openings[3] >= 0.45 && state.contents[2] >= capacities[2] * 0.15 },
    { ...purple, done: () => purpleReady },
    { target: valveButtons[5], title: "V06으로 현장 공급 시작", hint: "혼합 탱크 아래 V06을 50% 정도 열면 공장과 탱크로리 출하장이 가동됩니다.", done: () => state.flow[5] >= minimumFlow },
    { target: filterGuideRows[0].filter, title: "B1 막힘 상태 보기", hint: `막힘 ${pct(filter.clog)} · 15%가 되면 B1을 교체합니다. B1을 닫기 전에 B2나 B3 중 한 라인이 통기 중인지 확인하세요.`, done: () => filter.clog >= 0.15 || filter.serviced },
    filterGuideStep(0, "inlet", false, "사용 중인 B1 격리 · 입구"),
    filterGuideStep(0, "outlet", false, "사용 중인 B1 격리 · 출구"),
    { target: filterGuideRows[0].filter, title: "격리된 B1 교체", hint: "오른쪽 가운데 필터 아이콘을 누른 채 1층 B1 필터 위로 끌어다 놓으세요.", done: () => filter.serviced },
    filterGuideStep(0, "inlet", true, "새 필터 B1 복귀 · 입구"),
    filterGuideStep(0, "outlet", true, "새 필터 B1 복귀 · 출구")
  ];
  while (guideStep < steps.length && steps[guideStep].done()) guideStep++;
  if (guideStep < steps.length) {
    return { ...steps[guideStep], step: `${guideStep + 1} / ${steps.length}` };
  }
  if (!redReady) return red;
  if (!purpleReady) return purple;
  if (state.flow[5] < minimumFlow) {
    return { target: valveButtons[5], title: "현장 공급량 맞추기", hint: "V06을 더 열어 정상 공급에 맞추세요. 혼합 탱크 수위가 낮으면 V04도 확인하세요." };
  }
  const hold = `${Math.floor(state.supplyTime)}/${goalTime}초`;
  const correction = red.correction >= purple.correction ? red : purple;
  if (correction.correction >= 0.025) {
    return { ...correction, title: `정상 공급 유지 · ${hold}` };
  }
  return { target: null, title: "정상 공급 유지", hint: `두 농도를 목표 범위로 유지하세요. ${hold}` };
}
function setGuidedTarget(target) {
  if (guidedTarget === target) return;
  guidedTarget?.classList.remove("guide-target");
  guidedTarget = target;
  guidedTarget?.classList.add("guide-target");
}
function presentLesson(guide) {
  closeValvePanel();
  setText($("#lessonStep"), guide.step ? `실습 ${guide.step}단계` : "공급 유지");
  setText($("#lessonTitle"), guide.title);
  setText($("#lessonHint"), guide.step ? guide.hint : "2차 탱크를 30%, 혼합 탱크를 20% 근처로 조절하며 정상 공급을 12초 유지하세요.");
  setText($("#lessonResume"), guide.target ? "조작하기" : "계속하기");
  lesson.showModal();
}
function renderGuide() {
  if (lesson.open) return activeGuide;
  activeGuide = guideForCurrentState();
  setGuidedTarget(activeGuide?.target ?? null);
  guideActions.hidden = !activeGuide;
  if (activeGuide && presentedStep !== guideStep && !instructions.open) {
    presentedStep = guideStep;
    presentLesson(activeGuide);
  }
  return activeGuide;
}
const secondConcentrationNotice = $("#secondConcentrationNotice");
const mixConcentrationNotice = $("#mixConcentrationNotice");
function updateUI() {
  state.contents.forEach((value, i) => {
    const level = value >= capacities[i] ? "100%" : `${Math.min(99, Math.round(value / capacities[i] * 100))}%`;
    setText(levelLabels[i], level);
    const flood = state.floods[i];
    const indicator = tankIndicators[i];
    const remaining = Math.max(0, fullTankLimit - flood.fullTime);
    const fullness = level === "100%" ? `만수위 · ${Math.ceil(remaining)}초 남음` : "밸브를 눌러 개도 조절";
    setText(indicator, flood.response > 0 && level !== "100%" ? "바닥 청소 중" : fullness);
    indicator.parentElement.classList.toggle("flood-alert", flood.spilling || level === "100%");
  });
  openingLabels.forEach((node, i) => setText(node, pct(state.openings[i])));
  inletScene.classList.toggle("inlet-flowing", state.flow[0] > 0);
  additiveScene.classList.toggle("additive-flowing", state.flow[4] > 0);
  redScene.classList.toggle("additive-flowing", state.flow[2] > 0);
  setText(concentrationValue, state.contents[2] > 0 ? (mixtureConcentration() * 100).toFixed(1) + "%" : "—");
  const secondOnTarget = isTargetConcentration(secondConcentration(), secondTarget);
  const mixOnTarget = isTargetConcentration(mixtureConcentration(), targetConcentration);
  concentrationValue.parentElement.classList.toggle("on-target", mixOnTarget);
  setText(secondConcentrationValue, state.contents[1] > 0 ? (secondConcentration() * 100).toFixed(1) + "%" : "—");
  secondConcentrationValue.parentElement.classList.toggle("on-target", secondOnTarget);
  updateConcentrationNotice(secondConcentrationNotice, state.contents[1], secondConcentration(), secondTarget, "V03", "25~35%");
  updateConcentrationNotice(mixConcentrationNotice, state.contents[2], mixtureConcentration(), targetConcentration, "V05", "15~25%");
  [0, state.flow[1], state.flow[3], state.flow[3], state.flow[5]].forEach((flow, i) => {
    const color = i === 4 ? mixPalette().shadow : i >= 2 ? secondPalette().shadow : teal.shadow;
    floorBeams[i].style.setProperty("--shaft", flow > 0 ? color : "#51444d");
  });
  replacement.setAttribute("aria-pressed", String(state.replaceTool));
  document.body.classList.toggle("tool-selected", state.replaceTool);
  state.banks.forEach((bank, i) => {
    const view = bankUI[i];
    const active = bank.filters.filter(isPassing).length;
    const minimum = minimumPassingFilters[i];
    setText(view.count, `통기 ${active}/3 · 최소 ${minimum}개`);
    view.count.classList.toggle("alarm", active < minimum);
    bank.filters.forEach((filter, j) => {
      const row = view.rows[j];
      setText(row.inlet.firstElementChild, "입구 " + valveStatus(filter.inlet));
      setText(row.outlet.firstElementChild, "출구 " + valveStatus(filter.outlet));
      row.inlet.classList.toggle("passing", filter.inlet > 0);
      row.outlet.classList.toggle("passing", filter.outlet > 0);
      const clogPercent = Math.floor(filter.clog * 100);
      const replacementDue = filter.clog >= filterReplacementThreshold;
      setText(row.filter.firstElementChild, `${row.id} · ${clogPercent}%`);
      row.filter.classList.toggle("replacement-due", replacementDue);
      row.warning.hidden = !replacementDue;
      row.filter.dataset.isolated = String(!filter.inlet && !filter.outlet);
      row.filter.classList.toggle("worn", filter.clog >= 0.35);
      row.filter.classList.toggle("replaced", filter.flash > state.time);
    });
  });
  updateProductDisplay();
  const [prep, final] = state.banks;
  const fieldBlocked = !final.filters.some(isPassing);
  let title;
  if (state.outcome) {
    title = state.outcome === "won" ? "현장 공급 성공" : "게임오버";
    if (state.explosion && !state.explosion.revealed) {
      const canvas = state.explosion.tank === 1 ? secondCanvas : mixCanvas;
      canvas.scrollIntoView({ block: "center" });
      state.explosion.revealed = true;
    }
    if (!result.open && (!state.explosion || state.explosion.elapsed >= explosionDuration)) {
      if (state.floodFailure !== null) {
        [prepCanvas, secondCanvas, mixCanvas][state.floodFailure].scrollIntoView({ block: "center" });
      }
      setText($("#resultTitle"), title);
      setText($("#resultCause"), state.cause);
      result.classList.toggle("failed", state.outcome === "lost");
      result.showModal();
    }
  } else if (final.started) {
    const stableFlow = state.flow[5] >= minimumFlow;
    title = fieldBlocked ? "현장 공급 중단" : stableFlow ? "현장 공급 중" : "현장 공급량 부족";
  } else if (prep.started) title = "혼합 탱크 채우기";
  else if (state.primed) title = "2차 탱크 이송 중";
  else title = "1차 탱크 준비";
  const guide = renderGuide();
  const progress = state.supplyTime > 0 ? ` · ${Math.floor(state.supplyTime)}/${goalTime}초` : "";
  setText(missionTitle, guide?.step ? `운전 실습 ${guide.step}` : title + progress);
  missionHint.hidden = Boolean(state.outcome) || (!fieldBlocked && state.time >= state.tipUntil);
  if (!missionHint.hidden) {
    setText(missionHint, fieldBlocked ? "경고 · 1층 통기 라인이 없습니다. 필터 하나의 입구와 출구를 열어 현장 공급을 재개하세요." : state.tip);
  }
  updateValvePanel();
  setText(online, lesson.open ? "일시 정지" : state.outcome === "lost" ? "운전 종료" : fieldBlocked ? "1층 통기 경고" : final.started ? "현장 공급 중" : state.flow.some((value) => value > 0) ? "라인 운전 중" : "운전 대기");
}

const productPanel = $("#productPanel");
const productReading = $("#productReading");
const productTotal = $("#productTotal");
const productStatus = $("#productStatus");
const productConcentrationNotice = $("#productConcentrationNotice");
function updateProductDisplay() {
  if (!productPanel) return;
  const yard = state.yard;
  const stopped = state.outcome === "lost";
  const rejecting = !stopped && (yard.pendingWaste > 0 || yard.wasteFlow > 0);
  setText(productReading, `${(stopped ? 0 : yard.qualified).toFixed(1)} L/s`);
  setText(productTotal, `${yard.production.toFixed(1)} L`);
  setText(productStatus, stopped ? "운전 종료" :
    rejecting ? (yard.wasteFlow > 0 ? "폐기통으로 배출 중" : yard.worker === 1 ? "폐기 밸브 전환 중" : "작업자가 폐기 밸브로 이동 중") :
    yard.diverter > 0 ? "제품 라인으로 복귀 중" :
    yard.productFlow > 0 ? "제품 탱크로 이송 중" : "공급 대기");
  productPanel.classList.toggle("rejecting", rejecting);
  if (productConcentrationNotice) {
    productConcentrationNotice.hidden = Boolean(state.outcome) || state.flow[5] <= 0 || yard.qualified > 0;
  }
}

const teal = { shadow: "#227d77", body: "#2b9b8d", light: "#6ef1cb" };
const violet = { shadow: "#6e469d", body: "#9b69d1", light: "#dca7ff" };
const red = { shadow: "#a04346", body: "#d5645a", light: "#ffac8c" };
const blendColor = (a, b, t) => {
  const channel = (index) => Math.round(parseInt(a.slice(index, index + 2), 16) * (1 - t) + parseInt(b.slice(index, index + 2), 16) * t).toString(16).padStart(2, "0");
  return "#" + channel(1) + channel(3) + channel(5);
};
function blendPalette(from, to, amount) {
  return {
    shadow: blendColor(from.shadow, to.shadow, amount),
    body: blendColor(from.body, to.body, amount),
    light: blendColor(from.light, to.light, amount)
  };
}
function secondPalette() {
  return blendPalette(teal, red, clamp(secondConcentration() * 2));
}
function mixPalette() {
  const purple = mixtureConcentration();
  const redFraction = concentration(state.mixRed, state.contents[2]);
  const redTint = purple < 1 ? clamp(2 * redFraction / (1 - purple)) : 0;
  return blendPalette(blendPalette(teal, red, redTint), violet, clamp(2 * purple));
}
const rect = (x, y, w, h, color) => {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
};
function roundedRoute(points) {
  const route = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i];
    const [px, py] = points[i - 1];
    const [nx, ny] = points[i + 1];
    const before = Math.hypot(x - px, y - py);
    const after = Math.hypot(nx - x, ny - y);
    const radius = Math.min(8, before / 2, after / 2);
    if (radius < 1) { route.push(points[i]); continue; }
    const ax = x + (px - x) * radius / before;
    const ay = y + (py - y) * radius / before;
    const bx = x + (nx - x) * radius / after;
    const by = y + (ny - y) * radius / after;
    for (let step = 0; step <= 5; step++) {
      const t = step / 5;
      const u = 1 - t;
      route.push([u * u * ax + 2 * u * t * x + t * t * bx, u * u * ay + 2 * u * t * y + t * t * by]);
    }
  }
  route.push(points[points.length - 1]);
  return route;
}
function strokeRoutes(routes, color, width) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  for (const route of routes) {
    ctx.moveTo(...route[0]);
    for (let i = 1; i < route.length; i++) ctx.lineTo(...route[i]);
  }
  ctx.stroke();
}
function pipeShell(routes) {
  strokeRoutes(routes, "#45313e", 12);
  strokeRoutes(routes, "#79584f", 10);
  strokeRoutes(routes, "#d4a777", 8);
  strokeRoutes(routes, "#79635b", 5);
  strokeRoutes(routes, "#51444d", 3);
}
const water = "#4dd8bb";
const walls = [
  { sheet: "#7a8079", seam: "#575e60", light: "#969589" },
  { sheet: "#777a73", seam: "#555b5d", light: "#939184" },
  { sheet: "#67757a", seam: "#4e5963", light: "#899195" },
  { sheet: "#77757c", seam: "#535862", light: "#94919a" },
  { sheet: "#66757b", seam: "#4f5a65", light: "#879394" }
];
const backgrounds = new WeakMap();
function steelColumn(x, height) {
  rect(x, 0, 13, height, "#3e4651");
  rect(x + 2, 0, 9, height, "#676e76");
  rect(x + 2, 0, 2, height, "#a09a91");
  rect(x + 8, 0, 3, height, "#4b5461");
  for (const y of [2, height - 14]) {
    rect(x, y, 13, 5, "#484d57");
    rect(x, y, 13, 1, "#afa38f");
    rect(x + 3, y + 2, 2, 2, "#c2b39e");
    rect(x + 9, y + 2, 2, 2, "#8d8d8b");
  }
}
function serviceDuct(x, y, w) {
  rect(x, y + 2, w, 12, "#454b55");
  rect(x + 1, y + 1, w - 2, 10, "#8f9999");
  rect(x + 1, y + 2, w - 2, 2, "#c5c1ad");
  rect(x + 1, y + 8, w - 2, 3, "#646e77");
  for (const offset of [7, w - 9]) {
    rect(x + offset, y, 3, 13, "#58616c");
    rect(x + offset, y, 1, 12, "#b4b1a5");
  }
  rect(x + w - 18, y + 10, 15, 7, "#646e75");
  rect(x + w - 18, y + 15, 15, 2, "#414953");
}
function brace(x, y, dir, board) {
  const length = Math.min(board - y - 12, 42);
  for (let i = 0; i < length; i++) {
    const yy = y + i;
    const xx = x + dir * i;
    rect(xx, yy, 5, 1, "#535763");
    rect(xx + 1, yy, 1, 1, "#9d9690");
  }
}
function wallCabinet(x, y) {
  rect(x + 2, y + 2, 39, 24, "#624753");
  rect(x, y, 39, 23, "#504454");
  rect(x + 1, y + 1, 36, 20, "#746573");
  rect(x + 2, y + 2, 34, 2, "#a38c83");
  rect(x + 4, y + 5, 19, 12, "#504551");
  rect(x + 6, y + 7, 15, 6, "#567875");
  rect(x + 9, y + 8, 4, 1, "#bad3a3");
  for (let i = 0; i < 3; i++) {
    rect(x + 26, y + 6 + i * 4, 2, 2, ["#edbd85", "#ad8168", "#aac19e"][i]);
    rect(x + 30, y + 6 + i * 4, 3, 1, "#564653");
  }
  rect(x + 7, y + 22, 2, 7, "#68515d");
  rect(x + 31, y + 22, 2, 7, "#68515d");
}
function wallVent(x, y) {
  rect(x + 2, y + 2, 35, 17, "#654c5a");
  rect(x, y, 35, 17, "#a18a7c");
  rect(x + 2, y + 2, 31, 13, "#554953");
  for (let i = 0; i < 4; i++) rect(x + 3, y + 3 + i * 3, 29, 1, "#9d857d");
  rect(x + 17, y + 2, 1, 12, "#baa18c");
}
function workShelf(x, y, variant) {
  rect(x, y, 45, 3, "#674b58");
  rect(x + 1, y, 42, 1, "#d6a279");
  rect(x + 4, y + 3, 3, 7, "#75515b");
  rect(x + 38, y + 3, 3, 7, "#75515b");
  for (let i = 0; i < 4; i++) {
    const xx = x + 4 + i * 9;
    const h = 6 + (i * 3 + variant * 5) % 8;
    rect(xx, y - h, 7, h, ["#ad8a76", "#6e7d75", "#a47166", "#8b7891"][i]);
    rect(xx + 1, y - h, 5, 2, "#e3b98d");
    rect(xx + 2, y - h + 4, 3, 2, "#d0a989");
  }
}
function floorProps(floor, board) {
  if (floor === 0) {
    workShelf(116, board - 7, floor);
    wallCabinet(318, 49);
  } else if (floor === 1) {
    wallCabinet(109, 47);
    workShelf(318, board - 8, floor);
  } else if (floor === 2) {
    wallVent(34, 70);
    wallCabinet(405, 57);
  } else if (floor === 3) {
    workShelf(107, board - 8, floor);
    wallCabinet(321, 47);
  } else {
    wallCabinet(34, 64);
    wallVent(407, 72);
  }
}
function background(height, floor) {
  const colors = walls[floor];
  const board = height - 13;
  rect(0, 0, 480, height, colors.sheet);
  for (let x = 2; x < 480; x += 9) {
    rect(x, 0, 2, board, colors.seam);
    rect(x + 2, 0, 1, board, colors.light);
  }
  rect(0, 0, 480, 11, "#39414c66");
  rect(0, 49, 480, 2, "#4b515b75");
  rect(0, 51, 480, 1, "#aaa3988c");
  rect(0, board - 8, 480, 8, "#4e565d");
  brace(22, 27, 1, board);
  brace(444, 27, -1, board);
  for (const x of [89, 377]) {
    steelColumn(x, board);
    rect(x - 4, board - 4, 21, 3, "#353940");
  }
  serviceDuct(24, 8, 59);
  serviceDuct(398, 8, 58);
  for (const x of [131, 340]) {
    rect(x, 6, 2, 19, "#333a46");
    rect(x + 21, 6, 2, 19, "#333a46");
    rect(x - 2, 23, 27, 6, "#414554");
    rect(x, 24, 23, 2, "#c6b98f");
    rect(x + 2, 26, 19, 2, "#ffe0a3");
  }
  floorProps(floor, board);
  if (floor === 0 || floor === 1 || floor === 3) {
    wallVent(30, 59);
    wallVent(412, 58);
  }
  for (const x of [24, 105, 344, 426]) {
    rect(x, board - 5, 27, 5, "#634f52");
    for (let stripe = 0; stripe < 27; stripe += 6) {
      rect(x + stripe, board - 5, 2, 5, "#bc9460");
      rect(x + stripe + 2, board - 5, 1, 2, "#d5ab73");
    }
  }
  rect(0, board, 480, 13, "#3f4752");
  rect(0, board, 480, 2, "#b9ad99");
  rect(0, board + 3, 480, 2, "#747c7d");
  rect(0, board + 10, 480, 3, "#343b47");
  for (let x = 9; x < 480; x += 18) {
    rect(x, board + 6, 10, 2, "#565e68");
    rect(x, board + 6, 2, 1, "#a0988e");
  }
  steelColumn(0, height);
  steelColumn(467, height);
}
function pipe(points, rate, index, palette = teal, sludge = false, clock = state.time) {
  const route = roundedRoute(points);
  pipeShell([route]);
  pipeFlow(route, rate, index, palette, sludge, clock);
}
function pipeFlow(points, rate, index, palette, sludge, clock = state.time) {
  if (!rate) return;
  strokeRoutes([points], palette.shadow, 3);
  const lengths = points.slice(1).map(([x,y], i) => Math.hypot(x - points[i][0], y - points[i][1]));
  const total = lengths.reduce((sum, l) => sum + l, 0);
  for (let start = (clock * (18 + rate * 3) + index * 7) % 15; start < total; start += 15) {
    let z = start;
    let segment = 0;
    while (z >= lengths[segment] && segment < lengths.length - 1) z -= lengths[segment++];
    const [x,y] = points[segment];
    const [nextX,nextY] = points[segment + 1];
    const amount = z / lengths[segment];
    const isSludge = sludge && Math.floor(start / 15) % 3 === 0;
    rect(x + (nextX - x) * amount - 1, y + (nextY - y) * amount - 1, isSludge ? 3 : 2, 2, isSludge ? "#c88a55" : palette.light);
  }
}
function roundBox(x, y, w, h, radius, color) {
  rect(x, y + radius, w, h - radius * 2, color);
  for (let row = 0; row < radius; row++) {
    const distance = radius - row - .5;
    const inset = Math.round(radius - Math.sqrt(radius * radius - distance * distance));
    rect(x + inset, y + row, w - inset * 2, 1, color);
    rect(x + inset, y + h - row - 1, w - inset * 2, 1, color);
  }
}
function pipeFlange(x, y, vertical = true) {
  const part = (side, along, width, length, color) => {
    if (vertical) rect(x + side, y + along, width, length, color);
    else rect(x + along, y + side, length, width, color);
  };
  part(-8, -3, 16, 7, "#4a3645");
  part(-7, -2, 14, 2, "#d8ad7c");
  part(-7, 1, 14, 2, "#96715c");
  part(-6, 0, 12, 1, "#564751");
  for (const edge of [-6, 4]) {
    part(edge, -2, 2, 2, "#f0cb96");
    part(edge, 2, 2, 1, "#624956");
  }
}
function coupling(x, y) {
  rect(x - 6, y - 3, 12, 7, "#543d46");
  rect(x - 5, y - 2, 10, 4, "#bb8a62");
  rect(x - 4, y - 2, 8, 1, "#f4c689");
}
function tank(x, y, w, h, volume, inlets, overflow, floor = 165, palette = teal) {
  for (const [jet] of inlets) coupling(jet, y + 1);
  coupling(x + Math.round(w / 2), y + h - 2);
  for (const leg of [x + 12, x + w - 19]) {
    rect(leg, y + h - 8, 7, floor - y - h + 8, "#5a3d47");
    rect(leg + 1, y + h - 5, 3, floor - y - h + 5, "#977157");
    rect(leg - 2, floor - 2, 11, 3, "#65434a");
  }
  roundBox(x, y + 2, w, h - 3, 11, "#543b46");
  roundBox(x + 2, y + 3, w - 4, h - 7, 9, "#ae755b");
  roundBox(x + 3, y + 3, w - 6, h - 10, 8, "#d9a572");
  roundBox(x + 6, y + 8, w - 12, h - 18, 7, "#784f51");
  roundBox(x + 8, y + 10, w - 17, h - 17, 5, "#284752");
  roundBox(x + 10, y + 12, w - 21, h - 21, 4, "#315b62");
  rect(x + 12, y + 4, w - 24, 1, "#f4c994");
  rect(x + 4, y + 11, 2, h - 25, "#e6bb83");
  rect(x + w - 7, y + 12, 2, h - 24, "#af765d");
  ctx.save();
  ctx.beginPath();
  ctx.rect(x + 8, y + 11, w - 17, h - 19);
  ctx.clip();
  const top = y + 12;
  const base = y + h - 9;
  const surface = base - (base - top) * volume;
  if (volume > 0) {
    rect(x + 8, surface, w - 19, base - surface + 1, palette.shadow);
    rect(x + 12, surface + 3, w - 25, Math.max(0, base - surface - 4), palette.body);
    rect(x + 15, surface + (base - surface) * .6, w - 30, (base - surface) * .4, palette.shadow);
    for (let i = x + 8; i < x + w - 11; i += 3) {
      const wave = Math.round(Math.sin(i * .34 + state.time * 6) * Math.min(1, volume * 20));
      rect(i, surface + wave, Math.min(3, x + w - 11 - i), 2, palette.light);
    }
    for (let i = 0; i < 16; i++) {
      const py = base - (i * 7 + state.time * (3 + i % 4)) % Math.max(1, base - surface);
      const px = x + 13 + ((i * 37) % (w - 28));
      rect(px, py, 1 + i % 2, 1, i % 4 ? palette.body : palette.light);
    }
  }
  for (const [jet, flow, color = teal] of inlets) {
    if (!flow) continue;
    const width = clamp(Math.round(flow * .55), 2, 8);
    rect(jet - width / 2, top - 4, width, surface - top + 5, color.body);
    for (let i = 0; i < 13; i++) {
      const py = top + (i * 7 + state.time * (48 + flow * 2)) % Math.max(1, surface - top);
      rect(jet - width / 2 + (i * 11 % width), py, 1, 2 + i % 3, color.light);
    }
    for (let i = 0; i < 6; i++) {
      const phase = (state.time * 4 + i / 6) % 1;
      rect(jet + (i % 2 ? 1 : -1) * phase * (5 + i), surface - Math.sin(phase * Math.PI) * (3 + i), 1, 1, color.light);
    }
  }
  for (const line of [.4, .75]) {
    const yy = base - (base - top) * line;
    for (let i = x + 10; i < x + w - 16; i += 8) rect(i, yy, 3, 1, "#b6ddd57a");
  }
  for (let i = 0; i <= 8; i++) rect(x + w - 9, top + (base - top) * i / 8, i % 2 ? 2 : 4, 1, "#8fa7a5");
  ctx.restore();
  for (const xx of [x + 8, x + w - 10]) {
    rect(xx, y + 8, 2, 2, "#f1c998");
    rect(xx, y + h - 9, 2, 2, "#e4b47d");
  }
  rect(x + 12, y + h - 6, w - 24, 2, "#ac745d");
  rect(x + 16, y + h - 4, w - 32, 1, "#d5a171");
  if (overflow) {
    for (let i = 0; i < 15; i++) {
      const drop = (state.time * (55 + i * 2) + i * 9) % (h + 10);
      rect(x - 2 - i % 4, y + 8 + drop, 1 + i % 2, 3, water);
    }
  }
}
function drawValve(x, y, value, vertical = true) {
  const dark = "#543944", shadow = "#9d503f", body = "#ce764e";
  const brass = "#eab370", shine = "#ffe0a1";
  for (let along = -8; along <= 8; along++) {
    const width = Math.abs(along) >= 6 ? 6 : 4 + Math.floor(Math.abs(along) / 3);
    if (vertical) rect(x - width, y + along, width * 2 + 1, 1, dark);
    else rect(x + along, y - width, 1, width * 2 + 1, dark);
  }
  for (const flange of [-7, 6]) {
    if (vertical) {
      rect(x - 5, y + flange, 11, 2, brass);
      rect(x - 4, y + flange, 2, 1, shine);
    } else {
      rect(x + flange, y - 5, 2, 11, brass);
      rect(x + flange, y - 4, 1, 2, shine);
    }
  }
  rect(x - 3, y - 4, 7, 9, shadow);
  rect(x - 2, y - 3, 4, 6, body);
  rect(x - 2, y - 3, 2, 2, shine);
  const wx = vertical ? x - 11 : x;
  const wy = vertical ? y : y - 9;
  if (vertical) {
    rect(x - 11, y - 2, 10, 5, dark);
    rect(x - 11, y - 1, 10, 2, brass);
  } else {
    rect(x - 2, y - 9, 5, 8, dark);
    rect(x - 1, y - 9, 2, 8, brass);
  }
  for (let dy = -7; dy <= 7; dy++) {
    for (let dx = -7; dx <= 7; dx++) {
      const square = dx * dx + dy * dy;
      if (square <= 55 && square >= 24) {
        const color = square > 42 ? dark : dx + dy < 0 ? brass : body;
        rect(wx + dx, wy + dy, 1, 1, color);
      }
    }
  }
  for (let spoke = 0; spoke < 3; spoke++) {
    const angle = value * Math.PI * 2 + spoke * Math.PI * 2 / 3;
    for (let distance = 1; distance <= 5; distance++) {
      rect(wx + Math.cos(angle) * distance, wy + Math.sin(angle) * distance, 1, 1, brass);
    }
  }
  rect(wx - 1, wy - 1, 3, 3, shine);
}
function boundCanvas(canvas, floor) {
  let layer = backgrounds.get(canvas);
  if (!layer) {
    layer = document.createElement("canvas");
    layer.width = canvas.width;
    layer.height = canvas.height;
    ctx = layer.getContext("2d");
    background(layer.height, floor);
    backgrounds.set(canvas, layer);
  }
  ctx = canvas.getContext("2d");
  ctx.drawImage(layer, 0, 0);
}
function blastCloud(x, y, radius, color, grain) {
  for (let dy = -radius; dy <= radius; dy += 2) {
    for (let dx = -radius; dx <= radius; dx += 2) {
      const distance = dx * dx + dy * dy;
      const edge = radius * radius - ((dx * dx + dy * 19 + grain + 3000) % 7) * radius;
      if (distance <= edge) rect(x + dx, y + dy, 2, 2, color);
    }
  }
}
function drawExplosion(tankIndex) {
  if (state.explosion?.tank !== tankIndex) return;
  const elapsed = state.explosion.elapsed;
  const x = 240, y = 57;
  blastCloud(x, y, 20, "#503740", 0);
  blastCloud(x, y, 15, "#312b37", 2);
  for (let i = 0; i < 28; i++) {
    const angle = i * 2.39996;
    const speed = 64 + (i * 23) % 95;
    const dx = Math.cos(angle) * speed * elapsed;
    const dy = Math.sin(angle) * speed * elapsed + 73 * elapsed * elapsed;
    if (elapsed < .78 + (i % 5) * .05) {
      rect(x + dx, y + dy, i % 3 + 2, 2 + i % 2, ["#fce1a0", "#fd8951", "#8d5150", "#d3a377"][i % 4]);
    }
  }
  for (let i = 0; i < 9; i++) {
    const angle = i * 2.39996;
    const spread = Math.min(elapsed * 72, 28 + i * 2);
    const radius = Math.round(6 + Math.min(elapsed * 35, 16) + i % 5);
    const color = elapsed < .26 ? (i % 3 ? "#ff9a4f" : "#ffe59b") : ["#583f4c", "#755260", "#977066"][i % 3];
    blastCloud(x + Math.cos(angle) * spread, y + Math.sin(angle) * spread - elapsed * 29, radius, color, i);
  }
  if (elapsed < .24) {
    const glow = Math.round(12 + elapsed * 50);
    blastCloud(x, y, glow, "#ffd274", 2);
    blastCloud(x, y, Math.max(2, glow - 8), "#fff3c4", 1);
  }
}
function drawFloodWorker(x, ground, direction, step, running, alarm, cleaning = true) {
  const stride = Math.sin(step);
  const bob = running ? Math.round(Math.abs(stride) * 2) : 0;
  ctx.save();
  ctx.translate(Math.round(x), ground - bob);
  ctx.scale(direction, 1);
  rect(-7, 0, 14, 2, "#392e425e");
  rect(-5, -23, 11, 6, "#b47d3b");
  rect(-3, -24, 6, 2, "#e5b765");
  rect(-6, -19, 13, 2, "#ffd486");
  rect(-3, -17, 8, 6, "#dca07f");
  rect(2, -15, 2, 1, "#654253");
  rect(-4, -12, 9, 8, "#8d694e");
  rect(-3, -11, 6, 5, "#e4ae69");
  rect(-4, -8, 9, 2, "#f2c28b");
  const feet = running ? Math.round(stride * 4) : 2;
  rect(-4 - feet, -5, 4, 5, "#4d405a");
  rect(2 + feet, -5, 4, 5, "#69566d");
  rect(-4 - feet, -1, 5, 2, "#3f344c");
  rect(2 + feet, -1, 5, 2, "#3f344c");
  const sweep = running ? 5 : 12 + stride * 5;
  const handle = running ? [[4, -14], [10, -4]] : [[6, -12], [sweep, -1]];
  if (cleaning) {
    strokeRoutes([handle], "#ddba8c", 2);
    rect(running ? 8 : sweep - 3, running ? -5 : -1, 7, 3, "#c29572");
  }
  rect(4, -10, 4, 3, "#e7ac85");
  if (alarm && running) {
    rect(-3, -38, 7, 11, "#673646");
    rect(-1, -37, 3, 6, "#ffce80");
    rect(-1, -30, 3, 2, "#ffce80");
  }
  ctx.restore();
}
function drawFloorFlood(index, palette, bottom) {
  const flood = state.floods[index];
  if (flood.response <= 0 && flood.fullTime <= 0) return;
  const phase = state.time;
  if (flood.depth > 0) {
    const height = Math.max(2, Math.round(flood.depth * 42));
    const spread = Math.min(240, 40 + flood.response * 40);
    const top = bottom - height;
    const left = Math.round(240 - spread);
    const right = Math.round(240 + spread);
    ctx.globalAlpha = 0.60;
    rect(left, top + 2, right - left, height - 1, palette.body);
    ctx.globalAlpha = 1;
    for (let x = left; x < right; x += 7) {
      const y = top + Math.sin(x * .17 - phase * 6) * 1.5;
      rect(x, y, Math.min(5, right - x), 1, palette.light);
    }
    for (let i = 0; i < 14; i++) {
      const x = left + ((phase * 22 + i * 39) % Math.max(1, right - left));
      const y = top + 2 + i % Math.max(1, height - 2);
      rect(x, y, 3, 1, palette.light);
    }
  }
  if (flood.spilling || flood.fullTime > 0) {
    const bright = Math.sin(phase * 10) > 0;
    for (const x of [32, 448]) {
      rect(x - 7, 15, 14, 3, "#4b3b50");
      roundBox(x - 6, 7, 12, 9, 3, bright ? "#ff6a54" : "#b73d4a");
      rect(x - 3, 9, 4, 2, bright ? "#ffe0a0" : "#e17a72");
      if (bright) {
        rect(x - 11, 9, 3, 2, "#ff9b77");
        rect(x + 8, 9, 3, 2, "#ff9b77");
      }
    }
  }
  if (flood.response <= 0) return;
  for (const [i, direction] of [[0, 1], [1, -1]]) {
    const elapsed = Math.max(0, flood.response - i * .22);
    const distance = Math.min(134, elapsed * 102);
    const running = distance < 134;
    const x = direction > 0 ? 23 + distance : 457 - distance;
    drawFloodWorker(x, bottom - 6, direction, elapsed * (running ? 16 : 7), running, flood.spilling);
    if (!running && flood.depth > 0) {
      const offset = (Math.sin(elapsed * 7) + 1) * 8;
      rect(x + direction * (10 + offset), bottom - 5 - (i % 2), 3, 1, palette.light);
    }
  }
}
function drawPrep(secondTint) {
  const [inlet, transfer, redFeed, next] = state.flow;
  const [v1, v2] = state.contents;
  boundCanvas(prepCanvas, 0);
  pipe([[-16, 17], [240, 17], [240, 28]], inlet, 0);
  pipe([[240, 82], [240, 109]], transfer, 1);
  tank(193, 26, 94, 59, v1 / capacities[0], [[240, inlet]], v1 === capacities[0] && inlet > transfer, 104);
  pipeFlange(31, 17, false);
  pipeFlange(184, 17, false);
  drawValve(132, 17, state.openings[0], false);
  drawValve(240, 93, state.openings[1]);
  drawFloorFlood(0, teal, 105);

  boundCanvas(secondCanvas, 1);
  pipe([[240, 0], [240, 28]], transfer, 0);
  pipe([[496, 20], [283, 20], [283, 27]], redFeed, 1, red);
  pipe([[240, 88], [240, 115]], next, 2, secondTint, true);
  tank(176, 25, 128, 65, v2 / capacities[1], [[240, transfer], [283, redFeed, red]], v2 === capacities[1] && transfer + redFeed > next, 110, secondTint);
  pipeFlange(240, 10);
  pipeFlange(435, 20, false);
  drawValve(371, 20, state.openings[2], false);
  drawValve(240, 100, state.openings[3]);
  drawFloorFlood(1, secondTint, 111);
  drawExplosion(1);
}
function drawMix(palette, secondTint) {
  boundCanvas(mixCanvas, 3);
  const [, , , inflow, additive, out] = state.flow;
  pipe([[240, 0], [240, 28]], inflow, 0, secondTint);
  pipe([[496, 20], [283, 20], [283, 27]], additive, 1, violet);
  pipe([[240, 88], [240, 115]], out, 2, palette, true);
  const level = state.contents[2] / capacities[2];
  tank(171, 25, 138, 65, level, [[240, inflow, secondTint], [283, additive, violet]], level === 1 && inflow + additive > out, 110, palette);
  if (inflow && additive && level > .06) {
    const surface = 81 - 44 * level;
    for (let i = 0; i < 34; i++) {
      const side = i % 2;
      const phase = (state.time * (.28 + (i % 4) * .06) + (i * 17 % 33) / 33) % 1;
      const x = (side ? 283 : 240) + (side ? -1 : 1) * 23 * phase + Math.sin(phase * 10 + i) * 5;
      const y = surface + 1 + Math.sin(phase * Math.PI) * Math.min(80 - surface, 8 + i % 11);
      rect(x, y, phase < .63 ? 2 : 1, 2, phase < .55 ? (side ? violet.light : secondTint.light) : palette.light);
    }
  }
  pipeFlange(240, 10);
  pipeFlange(435, 20, false);
  drawValve(371, 20, state.openings[4], false);
  drawValve(240, 100, state.openings[5]);
  drawFloorFlood(2, palette, 111);
  drawExplosion(2);
}
function drawCartridge(x, y, filter, palette) {
  rect(x - 15, y - 10, 30, 21, "#0c151a");
  rect(x - 14, y - 9, 28, 18, "#cc996b");
  rect(x - 12, y - 7, 24, 14, filter.flow ? palette.shadow : "#263c40");
  for (let i = -10; i <= 10; i += 3) rect(x + i, y - 6, 1, 12, "#9abb99");
  for (let i = 0; i < filter.clog * 42; i++) {
    rect(x - 11 + i * 9 % 22, y - 6 + (i * i * 5 + i * 7) % 12, 2, 2, i % 3 ? "#9c653e" : "#e4a66b");
  }
  rect(x - 13, y - 9, 26, 1, "#f7cd92");
  rect(x + 10, y - 7, 2, 2, filter.clog >= .35 ? "#ffa969" : "#a0e3cc");
  if (filter.flash > state.time) {
    for (let i = 0; i < 8; i++) {
      const distance = (0.8 - filter.flash + state.time) * (9 + i * 2);
      rect(x + Math.cos(i * Math.PI / 4) * distance, y + Math.sin(i * Math.PI / 4) * distance, 2, 2, "#c2ffe6");
    }
  }
}
function drawBank(bank, view, palette, floor) {
  boundCanvas(view.canvas, floor);
  const flow = bank.filters.reduce((sum, filter) => sum + filter.flow, 0);
  const trunk = [[240, 0], [240, 116]];
  const left = roundedRoute([[240, 19], [130, 19], [130, 102], [240, 102]]);
  const right = roundedRoute([[240, 19], [350, 19], [350, 102], [240, 102]]);
  pipeShell([trunk, left, right]);
  pipeFlow([[240, 0], [240, 19]], flow, 0, palette, true);
  pipeFlow([[240, 102], [240, 116]], flow, 1, palette, false);
  bank.filters.forEach((filter, i) => {
    const x = branchColumns[i];
    const upper = x === 240 ? [[x, 19], [x, 57]] : roundedRoute([[240, 19], [x, 19], [x, 57]]);
    const lower = x === 240 ? [[x, 57], [x, 102]] : roundedRoute([[x, 57], [x, 102], [240, 102]]);
    pipeFlow(upper, filter.flow, i, palette, true);
    pipeFlow(lower, filter.flow, i, palette, false);
    coupling(x, 48);
    coupling(x, 67);
    drawValve(x, 33, filter.inlet);
    drawValve(x, 83, filter.outlet);
    drawCartridge(x, 57, filter, palette);
  });
  pipeFlange(340, 19, false);
  pipeFlange(186, 102, false);
  if (flow) {
    for (const y of [8, 111]) {
      rect(237, y - 2, 2, 2, palette.light);
      rect(241, y - 2, 2, 2, palette.light);
      rect(239, y, 2, 2, palette.light);
    }
  }
}
function paintRoof() {
  ctx = roofCanvas.getContext("2d");
  rect(0, 0, 480, 61, "#b88389");
  rect(0, 13, 480, 16, "#d5998e");
  rect(0, 29, 480, 32, "#e7ac8d");
  for (const [x, y, w] of [[13, 13, 46], [236, 11, 37], [390, 17, 57]]) {
    rect(x, y, w, 3, "#ecc097");
    rect(x + 9, y - 2, w - 17, 2, "#ecc097");
  }
  for (const [x, y] of [[64, 12], [82, 3], [370, 7], [386, 15]]) {
    rect(x, y + 1, 12, 43 - y, "#53606a");
    rect(x + 2, y + 4, 7, 38 - y, "#7c8990");
    rect(x + 2, y + 4, 2, 36 - y, "#a2a9a1");
    rect(x - 2, y, 16, 4, "#563d4b");
    rect(x - 1, y + 1, 13, 1, "#d2a483");
    for (let joint = y + 8; joint < 37; joint += 5) rect(x + 2, joint, 8, 1, "#52626b");
  }
  for (const origin of [23, 131, 239, 347]) {
    for (let dx = 0; dx < 110; dx += 2) {
      const top = Math.round(40 - Math.min(dx, 80) * .30);
      rect(origin + dx, top, 2, 52 - top, "#584657");
      rect(origin + dx, top + 3, 2, Math.max(2, 47 - top), "#727f84");
      rect(origin + dx, top, 2, 2, "#a7ada2");
      if (dx < 78 && dx % 8 === 0) rect(origin + dx, top + 6, 2, Math.max(2, 42 - top), "#596671");
    }
    rect(origin + 80, 18, 25, 29, "#4e5b67");
    rect(origin + 83, 23, 18, 19, "#3d4955");
    for (let slat = 0; slat < 5; slat++) {
      rect(origin + 84, 24 + slat * 3, 16, 1, "#8a9899");
    }
  }
  rect(6, 47, 468, 11, "#644653");
  rect(6, 48, 468, 2, "#d2a17b");
  rect(11, 53, 458, 2, "#a07466");
  rect(0, 58, 480, 3, "#523c4a");
  for (let x = 15; x < 472; x += 18) {
    rect(x, 55, 7, 3, "#7c5661");
    rect(x + 1, 55, 5, 1, "#c69374");
  }
}
function drawYardBackdrop() {
  rect(0, 0, 480, 115, "#e1a78e");
  rect(0, 17, 480, 24, "#efbb99");
  rect(0, 41, 480, 24, "#f3c6a0");
  for (const [x, y] of [[18, 17], [155, 14], [284, 13], [395, 23]]) {
    rect(x, y + 3, 37, 5, "#f8d6ae");
    rect(x + 7, y, 18, 4, "#f8d6ae");
    rect(x + 28, y + 5, 18, 3, "#f8d6ae");
  }
  for (let slope = 0; slope < 480; slope += 8) {
    const y = 52 - 5 * Math.sin(slope * .043) - 3 * Math.cos(slope * .017);
    rect(slope, y, 8, 40, "#aa7f83");
    rect(slope, y + 9, 8, 34, "#937081");
  }
  for (const [x, h, width] of [[7, 16, 20], [34, 22, 16], [173, 20, 25], [202, 14, 15], [367, 19, 30], [404, 25, 20], [440, 18, 29]]) {
    rect(x, 65 - h, width, h + 21, "#886d80");
    rect(x + 4, 61 - h, width - 8, 7, "#886d80");
    rect(x + 4, 69 - h, 3, 4, "#dfad97");
  }
  rect(0, 78, 480, 37, "#69515c");
  rect(0, 84, 480, 8, "#8b7072");
  rect(0, 90, 480, 25, "#66535e");
  rect(0, 91, 480, 2, "#b98b79");
  rect(0, 113, 480, 2, "#513e4d");
  for (let x = 0; x < 480; x += 31) {
    rect(x + 7, 107, 17, 2, "#bd9380");
    rect(x + 1, 96, 8, 1, "#7e6368");
  }
  for (const x of [74, 112]) {
    rect(x, 22, 12, 25, "#9d5d57");
    rect(x + 2, 22, 3, 25, "#c58266");
    rect(x + 10, 22, 2, 25, "#704750");
    rect(x - 2, 21, 16, 4, "#553c4a");
    rect(x - 1, 21, 13, 1, "#d5a483");
    rect(x, 31, 12, 2, "#c78c70");
  }
  rect(42, 43, 135, 41, "#77515a");
  rect(44, 45, 132, 34, "#838586");
  for (let x = 48; x < 175; x += 6) {
    rect(x, 46, 1, 33, "#636771");
    rect(x + 1, 46, 1, 33, "#a0a299");
  }
  rect(39, 40, 141, 5, "#634653");
  rect(43, 39, 133, 3, "#a8a898");
  rect(47, 81, 129, 4, "#948b81");
  rect(62, 51, 95, 26, "#553d4d");
  rect(64, 53, 91, 22, "#714e55");
  rect(64, 73, 91, 2, "#b48062");
  rect(27, 84, 149, 4, "#4f3b49");
  for (const x of [184, 299]) {
    rect(x, 38, 5, 50, "#785053");
    rect(x + 1, 39, 1, 47, "#bd9579");
    rect(x - 2, 86, 9, 4, "#51414d");
  }
  rect(178, 34, 132, 7, "#5c424f");
  rect(178, 35, 132, 2, "#adb2a7");
  for (let x = 183; x < 305; x += 12) rect(x, 37, 4, 2, "#d2a365");
  rect(231, 40, 18, 3, "#7f5861");
  rect(236, 43, 8, 4, "#f1bd78");
  rect(322, 79, 41, 5, "#563f4b");
  for (const x of [393, 459]) {
    rect(x, 61, 2, 28, "#715565");
    rect(x - 3, 60, 8, 4, "#76505a");
    rect(x - 1, 60, 5, 2, "#ffcf91");
  }
  rect(394, 71, 66, 2, "#8c6973");
}
function drawWorkshop(flow, clock) {
  const running = flow > 0;
  for (const [x, y, phase] of [[80, 63, 0], [101, 64, 2]]) {
    roundBox(x - 8, y - 8, 17, 17, 5, running ? "#bd8663" : "#906860");
    roundBox(x - 5, y - 5, 11, 11, 4, "#6a4853");
    for (let i = 0; i < 6; i++) {
      const angle = (running ? clock * 3 : 0) + phase + i * Math.PI / 3;
      rect(x + 5 * Math.cos(angle) - 1, y + 5 * Math.sin(angle) - 1, 3, 3, running ? "#f6cc91" : "#a88a76");
    }
    rect(x - 1, y - 1, 3, 3, "#523e50");
  }
  rect(114, 68, 39, 3, "#b68469");
  rect(115, 71, 38, 2, "#503e4b");
  if (!running) return;
  for (let i = 0; i < 3; i++) {
    const x = 115 + (clock * 24 + i * 13) % 33;
    rect(x, 62, 5, 6, "#e9af72");
    rect(x + 1, 62, 4, 2, "#ffdc99");
  }
  for (const [x, offset] of [[80, 0], [117, 0.45]]) {
    for (let i = 0; i < 4; i++) {
      const t = (clock * .85 + offset + i / 4) % 1;
      const size = 4 + Math.floor(t * 6);
      const dx = t * 20;
      roundBox(x + dx, 16 - t * 21, size, size, 2, t < .5 ? "#ffe0b9" : "#f3c4a1");
    }
  }
}
function drawTanker(x, load, palette, clock, moving) {
  const y = 98;
  rect(x - 48, y + 2, 87, 3, "#4e3e4a");
  rect(x - 43, y - 9, 81, 5, "#573f4c");
  roundBox(x - 22, y - 29, 57, 22, 7, "#523e4b");
  roundBox(x - 20, y - 28, 53, 18, 6, "#d9c0a1");
  rect(x - 17, y - 26, 44, 2, "#f9e5b9");
  roundBox(x - 17, y - 23, 44, 10, 4, "#826b71");
  const filled = Math.round(load / tankerCapacity * 40);
  if (filled > 0) rect(x - 15, y - 21, filled, 6, palette.body);
  rect(x - 15, y - 21, filled, 1, palette.light);
  rect(x - 2, y - 31, 6, 3, "#b88765");
  roundBox(x - 44, y - 24, 22, 18, 3, "#533e50");
  rect(x - 42, y - 21, 18, 13, "#497d7a");
  rect(x - 39, y - 20, 10, 6, "#f2d4a5");
  rect(x - 39, y - 17, 8, 3, "#8bb1a1");
  rect(x - 44, y - 10, 4, 3, "#ffd084");
  rect(x + 34, y - 12, 4, 3, "#e38672");
  for (const offset of [-33, 13, 28]) {
    const axle = x + offset;
    roundBox(axle - 5, y - 7, 11, 11, 3, "#403342");
    rect(axle - 2, y - 4, 5, 5, "#a0807b");
    const angle = moving ? clock * 21 : 0;
    rect(axle + Math.cos(angle) * 2, y - 2 + Math.sin(angle) * 2, 1, 1, "#f3c995");
  }
}
function drawWasteStation(yard, wasteFlow, palette) {
  const x = 163;
  const top = 47;
  roundBox(x - 13, top + 2, 27, 34, 4, "#4b3748");
  roundBox(x - 11, top + 3, 23, 30, 3, "#bb8058");
  rect(x - 8, top + 5, 3, 25, "#e1a970");
  rect(x + 7, top + 5, 3, 25, "#86564d");
  rect(x - 12, top + 5, 25, 2, "#f0bb78");
  rect(x - 12, top + 27, 25, 3, "#74505a");
  roundBox(x - 4, top + 9, 9, 16, 2, "#4f3b49");
  const fill = Math.round(12 * (yard.wasteVolume / (yard.wasteVolume + 30)));
  if (fill > 0) {
    rect(x - 2, top + 23 - fill, 5, fill, palette.body);
    rect(x - 2, top + 23 - fill, 5, 1, palette.light);
  }
  for (let i = 0; wasteFlow > 0 && i < 4; i++) {
    rect(x - 2 + i % 3, top - 8 + (yard.clock * 32 + i * 4) % 13, 2, 3, palette.light);
  }

  const handwheelAngle = yard.diverter * Math.PI * 1.5;
  drawValve(240, 23, 1 - yard.diverter, false);
  for (let i = 0; i < 4; i++) {
    const angle = handwheelAngle + i * Math.PI / 2;
    rect(240 + Math.cos(angle) * 5, 16 + Math.sin(angle) * 5, 2, 2, "#ffd595");
  }
  if (yard.worker > 0) {
    const xWorker = 257 + (1 - yard.worker) * 142;
    const running = yard.worker < 1;
    drawFloodWorker(xWorker, 50, -1, yard.clock * 19, running, wasteFlow === 0 && yard.pendingWaste > 0, false);
    if (!running) {
      strokeRoutes([[[253, 39], [246, 32], [241 + Math.cos(handwheelAngle) * 4, 23 + Math.sin(handwheelAngle) * 4]]], "#e7ac85", 2);
    }
  }
}
function drawYard(palette) {
  let layer = backgrounds.get(yardCanvas);
  if (!layer) {
    layer = document.createElement("canvas");
    layer.width = yardCanvas.width;
    layer.height = yardCanvas.height;
    ctx = layer.getContext("2d");
    drawYardBackdrop();
    backgrounds.set(yardCanvas, layer);
  }
  ctx = yardCanvas.getContext("2d");
  ctx.drawImage(layer, 0, 0);
  const yard = state.yard;
  const stopped = state.outcome === "lost";
  const productFlow = stopped ? 0 : yard.productFlow;
  const wasteFlow = stopped ? 0 : yard.wasteFlow;
  const loading = stopped ? 0 : yard.loading;
  const waste = { shadow: "#89535b", body: "#bd6055", light: "#ffad77" };
  drawWorkshop(productFlow, yard.clock);
  rect(250, 48, 153, 4, "#75525a");
  rect(251, 48, 151, 1, "#c18c71");
  const inlet = [[240, 0], [240, 23]];
  const wasteLine = roundedRoute([[240, 23], [163, 23], [163, 43]]);
  const storageLine = roundedRoute([[240, 23], [342, 23], [342, 35]]);
  pipeShell([inlet, wasteLine, storageLine]);
  pipeFlow(inlet, productFlow || wasteFlow, 0, wasteFlow ? waste : palette, false, yard.clock);
  pipeFlow(wasteLine, wasteFlow, 1, waste, false, yard.clock);
  pipeFlow(storageLine, productFlow, 2, palette, false, yard.clock);
  pipeFlange(240, 6);
  pipeFlange(225, 23, false);
  pipeFlange(256, 23, false);
  pipeFlange(342, 29);
  pipe([[342, 58], [240, 58], [240, 67]], loading, 2, palette, false, yard.clock);
  pipeFlange(313, 58, false);
  pipeFlange(240, 66);
  tank(316, 31, 52, 41, clamp(yard.stock / 46), [[342, productFlow, palette]], false, 82, palette);
  drawWasteStation(yard, wasteFlow, waste);
  if (yard.phase === "arrive" || yard.phase === "load" || yard.phase === "depart") {
    drawTanker(yard.x, yard.load, palette, yard.clock, yard.phase !== "load");
  }
  if (loading > 0) {
    for (let i = 0; i < 4; i++) {
      rect(239 + i % 2, 64 + (yard.clock * 18 + i * 2) % 6, 2, 2, palette.light);
    }
  }
}
function draw() {
  const palette = mixPalette();
  const secondTint = secondPalette();
  drawPrep(secondTint);
  drawBank(state.banks[0], bankUI[0], secondTint, 2);
  drawMix(palette, secondTint);
  drawBank(state.banks[1], bankUI[1], palette, 4);
  drawYard(palette);
}

let lastFrame;
let lastPaint = -100;
function tick(now) {
  const dt = Math.min((now - (lastFrame ?? now)) / 1000, 0.075);
  lastFrame = now;
  if (dt > 0 && !document.hidden) {
    if (state.outcome === "won") advanceYard(dt, 0, false);
    else simulate(dt);
    if (state.explosion) state.explosion.elapsed = Math.min(explosionDuration, state.explosion.elapsed + dt);
    if (now - lastPaint >= 40) {
      updateUI();
      draw();
      lastPaint = now;
    }
  }
  requestAnimationFrame(tick);
}
paintRoof();
reset();
startGuide.showModal();
requestAnimationFrame(tick);
