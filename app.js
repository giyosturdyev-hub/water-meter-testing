
const API_URL = "https://script.google.com/macros/s/AKfycbxo_P_Ty7bVbcdPvnfcksw05bdRuGxeZL8nAkcMtTPBjyUDWNAa-_Gzewj7KyN1PT48-A/exec";

const MAX_METERS = 6;

let cameraStream = null;
let initialData = null;
let meterCount = 0;

const $ = id => document.getElementById(id);

async function apiRequest(action, payload = {}) {
  const response = await fetch(API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "text/plain;charset=utf-8"
    },
    body: JSON.stringify({ action, payload })
  });

  if (!response.ok) {
    throw new Error("Ошибка связи с сервером: " + response.status);
  }

  return await response.json();
}

async function loadInitialData() {
  try {
    initialData = await apiRequest("getInitialData");

    if (!initialData.success) {
      throw new Error(initialData.message || "Не удалось получить настройки");
    }

    console.log("Настройки загружены:", initialData);
  } catch (error) {
    console.error(error);
    alert("Не удалось связаться с сервером. Проверь подключение и адрес API.");
  }
}

function addMeter() {
  if (meterCount >= MAX_METERS) {
    alert("Можно добавить не более 6 испытуемых приборов.");
    return;
  }

  meterCount++;

  const number = meterCount;
  const container = $("metersList");

  const item = document.createElement("div");
  item.className = "meter-item";
  item.dataset.number = number;

  item.innerHTML = `
    <h4>Прибор №${number}</h4>

    <label>Серийный номер</label>
    <input class="serial" type="text"
      placeholder="Например, SN 00012345">

    <label>Начальное показание (м³)</label>
    <input class="meter-start" type="number"
      step="any" placeholder="Введите показание">

    <label>Конечное показание (м³)</label>
    <input class="meter-end" type="number"
      step="any" placeholder="Введите показание">

    <button class="button secondary remove-meter">
      Удалить прибор
    </button>
  `;

  item.querySelector(".remove-meter").addEventListener("click", () => {
    item.remove();
    meterCount--;
    updateMeterNumbers();
  });

  container.appendChild(item);
}

function updateMeterNumbers() {
  document.querySelectorAll(".meter-item").forEach((item, index) => {
    item.querySelector("h4").textContent =
      `Прибор №${index + 1}`;
  });
}

async function startCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    alert("Камера недоступна. Открой приложение через HTTPS.");
    return;
  }

  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: "environment" }
      },
      audio: false
    });

    $("camera").srcObject = cameraStream;
    $("cameraStatus").textContent = "Камера включена";
  } catch (error) {
    console.error(error);
    $("cameraStatus").textContent = "Не удалось включить камеру";
    alert("Не удалось получить доступ к камере. Проверь разрешения браузера.");
  }
}

function stopCamera() {
  if (cameraStream) {
    cameraStream.getTracks().forEach(track => track.stop());
    cameraStream = null;
  }

  $("camera").srcObject = null;
  $("cameraStatus").textContent = "Камера выключена";
}

function validateNumber(value, label) {
  const number = Number(value);

  if (value === "" || !Number.isFinite(number) || number < 0) {
    throw new Error(`Проверь поле: ${label}`);
  }

  return number;
}

async function finishTest() {
  try {
    const executor = $("executor").value.trim();

    if (!executor) {
      throw new Error("Укажи имя исполнителя.");
    }

    const referenceStart = validateNumber(
      $("referenceStart").textContent === "—"
        ? ""
        : $("referenceStart").textContent,
      "Начальное показание эталона"
    );

    const referenceEnd = validateNumber(
      $("referenceEnd").textContent === "—"
        ? ""
        : $("referenceEnd").textContent,
      "Конечное показание эталона"
    );

    if (referenceEnd <= referenceStart) {
      throw new Error("Конечное показание эталона должно быть больше начального.");
    }

    const meters = [];

    document.querySelectorAll(".meter-item").forEach(item => {
      const serial = item.querySelector(".serial").value.trim();

      if (!serial) {
        return;
      }

      const start = validateNumber(
        item.querySelector(".meter-start").value,
        `Начальное показание ${serial}`
      );

      const end = validateNumber(
        item.querySelector(".meter-end").value,
        `Конечное показание ${serial}`
      );

      if (end < start) {
        throw new Error(`Конечное показание прибора ${serial} меньше начального.`);
      }

      meters.push({
        serial,
        start,
        end
      });
    });

    if (meters.length === 0) {
      throw new Error("Добавь хотя бы один испытуемый прибор.");
    }

    if (meters.length > MAX_METERS) {
      throw new Error("Допускается не более 6 приборов.");
    }

    const confirmed = confirm(
      `Сохранить испытание для ${meters.length} прибор(ов)?`
    );

    if (!confirmed) return;

    $("finishTest").disabled = true;
    $("finishTest").textContent = "Сохранение...";

    const result = await apiRequest("saveTest", {
      executor,
      referenceStart,
      referenceEnd,
      meters
    });

    if (!result.success) {
      throw new Error(result.message || "Сервер не сохранил испытание.");
    }

    showResults(result);

    alert("Испытание успешно сохранено!");

  } catch (error) {
    alert(error.message);
  } finally {
    $("finishTest").disabled = false;
    $("finishTest").textContent = "Завершить испытание";
  }
}

function showResults(result) {
  const container = $("results");
  container.innerHTML = "";

  const results = result.results || [];

  results.forEach(item => {
    const row = document.createElement("div");

    let statusClass = "fail";

    if (item.status === "Годен") statusClass = "pass";
    if (item.status === "Повторить") statusClass = "repeat";

    row.className = `result-row ${statusClass}`;

    const title = document.createElement("strong");
    title.textContent = item.serial;

    const details = document.createElement("p");
    details.textContent =
      `Объём: ${item.volume} м³ | ` +
      `Отклонение: ${item.deviation} л | ` +
      `Погрешность: ${item.error}% | ` +
      `Оценка: ${item.status}`;

    row.append(title, details);
    container.appendChild(row);
  });
}

$("addMeter").addEventListener("click", addMeter);
$("startCamera").addEventListener("click", startCamera);
$("stopCamera").addEventListener("click", stopCamera);
$("finishTest").addEventListener("click", finishTest);

$("scanReference").addEventListener("click", () => {
  alert("Автоматическое распознавание эталона подключим следующим этапом.");
});

addMeter();
loadInitialData();
