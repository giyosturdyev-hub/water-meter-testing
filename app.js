
const API_URL = "https://script.google.com/macros/s/AKfycbxo_P_Ty7bVbcdPvnfcksw05bdRuGxeZL8nAkcMtTPBjyUDWNAa-_Gzewj7KyN1PT48-A/exec";

const MAX_METERS = 6;

let cameraStream = null;
let cameraTrack = null;
let initialData = null;
let meterCount = 0;

let qrDetector = null;
let qrDetectionRunning = false;
let qrAnimationId = null;
let lastQrScanTime = 0;
let jsQrLoaded = false;

const $ = id => document.getElementById(id);

// ---------- СВЯЗЬ С СЕРВЕРОМ ----------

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

// ---------- ИСПЫТУЕМЫЕ ПРИБОРЫ ----------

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
    item.querySelector("h4").textContent = `Прибор №${index + 1}`;
  });
}

// ---------- QR: ПОДГОТОВКА ----------

function createQrOverlay() {
  const stage = document.querySelector(".camera-stage");

  if (!stage) return;

  if (!$("qrDetectionFrame")) {
    const border = document.createElement("div");
    border.id = "qrDetectionFrame";

    Object.assign(border.style, {
      position: "absolute",
      display: "none",
      border: "3px solid #22c55e",
      borderRadius: "6px",
      pointerEvents: "none",
      zIndex: "10",
      boxSizing: "border-box"
    });

    stage.appendChild(border);
  }

  if (!$("qrStatus")) {
    const status = document.createElement("p");
    status.id = "qrStatus";
    status.textContent = "Ожидание камеры";

    status.style.cssText =
      "font-size:14px;color:#475569;margin-top:8px;";

    $("cameraStatus").insertAdjacentElement("afterend", status);
  }
}

function updateQrStatus(message) {
  createQrOverlay();

  if ($("qrStatus")) {
    $("qrStatus").textContent = message;
  }
}

// ---------- ЗАГРУЗКА QR-РАСПОЗНАВАТЕЛЯ ----------

function loadJsQR() {
  return new Promise((resolve, reject) => {
    if (window.jsQR) {
      jsQrLoaded = true;
      resolve();
      return;
    }

    const script = document.createElement("script");

    script.src =
      "https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js";

    script.onload = () => {
      if (window.jsQR) {
        jsQrLoaded = true;
        resolve();
      } else {
        reject(new Error("Библиотека jsQR не загрузилась."));
      }
    };

    script.onerror = () => {
      reject(new Error("Не удалось загрузить библиотеку jsQR."));
    };

    document.head.appendChild(script);
  });
}

async function prepareQrDetector() {
  if ("BarcodeDetector" in window) {
    try {
      qrDetector = new BarcodeDetector({
        formats: ["qr_code"]
      });

      console.log("Используем встроенный BarcodeDetector.");
      return;
    } catch (error) {
      console.warn("BarcodeDetector недоступен:", error);
    }
  }

  await loadJsQR();

  console.log("Используем библиотеку jsQR.");
}

// ---------- QR: ОТОБРАЖЕНИЕ РАМКИ ----------

function showQrFrame(x, y, width, height) {
  const video = $("camera");
  const frame = $("qrDetectionFrame");

  if (!video || !frame || !video.videoWidth) return;

  const videoWidth = video.videoWidth;
  const videoHeight = video.videoHeight;

  const scaleX = video.clientWidth / videoWidth;
  const scaleY = video.clientHeight / videoHeight;

  frame.style.left = (x * scaleX) + "px";
  frame.style.top = (y * scaleY) + "px";
  frame.style.width = (width * scaleX) + "px";
  frame.style.height = (height * scaleY) + "px";
  frame.style.display = "block";
}

function hideQrFrame() {
  const frame = $("qrDetectionFrame");

  if (frame) {
    frame.style.display = "none";
  }
}

// ---------- QR: АНАЛИЗ КАДРА ----------

async function detectQrInFrame(video) {
  if (qrDetector) {
    const codes = await qrDetector.detect(video);

    if (!codes.length) return null;

    const box = codes[0].boundingBox;

    return {
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
      data: codes[0].rawValue
    };
  }

  if (!window.jsQR) return null;

  const maxWidth = 960;
  const ratio = Math.min(1, maxWidth / video.videoWidth);

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(video.videoWidth * ratio);
  canvas.height = Math.round(video.videoHeight * ratio);

  const context = canvas.getContext("2d", {
    willReadFrequently: true
  });

  context.drawImage(video, 0, 0, canvas.width, canvas.height);

  const imageData = context.getImageData(
    0, 0, canvas.width, canvas.height
  );

  const code = window.jsQR(
    imageData.data,
    imageData.width,
    imageData.height,
    { inversionAttempts: "attemptBoth" }
  );

  if (!code) return null;

  const points = [
    code.location.topLeft,
    code.location.topRight,
    code.location.bottomRight,
    code.location.bottomLeft
  ];

  const xs = points.map(point => point.x);
  const ys = points.map(point => point.y);

  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const right = Math.max(...xs);
  const bottom = Math.max(...ys);

  return {
    x: x / ratio,
    y: y / ratio,
    width: (right - x) / ratio,
    height: (bottom - y) / ratio,
    data: code.data
  };
}

// ---------- QR: НЕПРЕРЫВНОЕ ОБНАРУЖЕНИЕ ----------

function startQrDetection() {
  qrDetectionRunning = true;
  lastQrScanTime = 0;

  $("recognitionFrame").style.display = "none";

  updateQrStatus("Ищем QR-код...");

  async function scanFrame(timestamp) {
    if (!qrDetectionRunning) return;

    qrAnimationId = requestAnimationFrame(scanFrame);

    if (timestamp - lastQrScanTime < 200) return;

    lastQrScanTime = timestamp;

    const video = $("camera");

    if (!video || video.readyState < 2 || !video.videoWidth) {
      return;
    }

    try {
      const qr = await detectQrInFrame(video);

      if (!qr) {
        hideQrFrame();
        updateQrStatus("QR-код не найден. Ищем...");
        return;
      }

      showQrFrame(qr.x, qr.y, qr.width, qr.height);

      updateQrStatus(
        "QR-код найден! Данные: " + qr.data
      );

      console.log("Обнаружен QR-код:", qr);

    } catch (error) {
      console.error("Ошибка распознавания QR:", error);
      updateQrStatus("Ошибка анализа изображения.");
    }
  }

  qrAnimationId = requestAnimationFrame(scanFrame);
}

function stopQrDetection() {
  qrDetectionRunning = false;

  if (qrAnimationId !== null) {
    cancelAnimationFrame(qrAnimationId);
    qrAnimationId = null;
  }

  hideQrFrame();

  if ($("recognitionFrame")) {
    $("recognitionFrame").style.display = "block";
  }

  updateQrStatus("Поиск QR-кода остановлен.");
}

// ---------- КАМЕРА ----------

function updateCameraStatus(message) {
  $("cameraStatus").textContent = message;
}

function getCameraDescription(track) {
  const settings = track.getSettings();

  const width = settings.width || "?";
  const height = settings.height || "?";
  const fps = settings.frameRate || "?";
  const focus = settings.focusMode || "не сообщается";

  return `Камера: ${width}×${height}, ${fps} кадр/с. Фокус: ${focus}`;
}

async function startCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    alert("Камера недоступна. Открой приложение через HTTPS.");
    return;
  }

  if (cameraStream) {
    stopCamera();
  }

  updateCameraStatus("Запрашиваем камеру...");

  try {
    const constraints = {
      audio: false,
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
        frameRate: { ideal: 30, max: 30 }
      }
    };

    cameraStream = await navigator.mediaDevices.getUserMedia(constraints);

    const video = $("camera");
    video.srcObject = cameraStream;

    await video.play();

    cameraTrack = cameraStream.getVideoTracks()[0];

    try {
      const capabilities = cameraTrack.getCapabilities
        ? cameraTrack.getCapabilities()
        : {};

      console.log("Возможности камеры:", capabilities);

      if (
        capabilities.focusMode &&
        capabilities.focusMode.includes("continuous")
      ) {
        await cameraTrack.applyConstraints({
          advanced: [{ focusMode: "continuous" }]
        });

        console.log("Непрерывный автофокус включён.");
      }

    } catch (focusError) {
      console.warn("Не удалось настроить автофокус:", focusError);
    }

    updateCameraStatus("Камера включена. " + getCameraDescription(cameraTrack));

    console.log("Параметры видеопотока:", cameraTrack.getSettings());

    createQrOverlay();

    updateQrStatus("Подготавливаем распознавание QR...");

    await prepareQrDetector();

    if (!cameraStream) return;

    startQrDetection();

    cameraTrack.addEventListener("ended", () => {
      stopQrDetection();
      updateCameraStatus("Камера отключена.");
      cameraStream = null;
      cameraTrack = null;
    });

  } catch (error) {
    console.error("Ошибка камеры или QR:", error);

    updateCameraStatus("Не удалось запустить камеру или распознавание QR.");

    alert(
      "Ошибка: " + error.message +
      "\nПроверь разрешения Safari и подключение к интернету."
    );

    stopCamera();
  }
}

function stopCamera() {
  stopQrDetection();

  if (cameraStream) {
    cameraStream.getTracks().forEach(track => track.stop());
    cameraStream = null;
  }

  cameraTrack = null;

  $("camera").srcObject = null;
  updateCameraStatus("Камера выключена.");
}

// ---------- ПРОВЕРКА ПОКАЗАНИЙ ----------

function validateNumber(value, label) {
  if (value === "" || value === null || value === undefined) {
    throw new Error(`Не заполнено поле: ${label}`);
  }

  const number = Number(String(value).replace(",", "."));

  if (!Number.isFinite(number) || number < 0) {
    throw new Error(`Проверь поле: ${label}`);
  }

  return number;
}

// ---------- СОХРАНЕНИЕ ИСПЫТАНИЯ ----------

async function finishTest() {
  const button = $("finishTest");

  try {
    const executor = $("executor").value.trim();

    if (!executor) {
      throw new Error("Укажи имя исполнителя.");
    }

    const referenceStart = validateNumber(
      $("referenceStart").value,
      "Начальное показание эталона"
    );

    const referenceEnd = validateNumber(
      $("referenceEnd").value,
      "Конечное показание эталона"
    );

    if (referenceEnd <= referenceStart) {
      throw new Error(
        "Конечное показание эталона должно быть больше начального."
      );
    }

    const meters = [];

    document.querySelectorAll(".meter-item").forEach(item => {
      const serial = item.querySelector(".serial").value.trim();
      const startValue = item.querySelector(".meter-start").value;
      const endValue = item.querySelector(".meter-end").value;

      if (!serial && !startValue && !endValue) return;

      if (!serial) {
        throw new Error("Укажи серийный номер каждого заполненного прибора.");
      }

      const start = validateNumber(
        startValue,
        `Начальное показание ${serial}`
      );

      const end = validateNumber(
        endValue,
        `Конечное показание ${serial}`
      );

      if (end < start) {
        throw new Error(
          `Конечное показание прибора ${serial} меньше начального.`
        );
      }

      meters.push({ serial, start, end });
    });

    if (meters.length === 0) {
      throw new Error("Добавь хотя бы один испытуемый прибор.");
    }

    if (meters.length > MAX_METERS) {
      throw new Error("Допускается не более 6 приборов.");
    }

    if (!confirm(`Сохранить испытание для ${meters.length} прибор(ов)?`)) {
      return;
    }

    button.disabled = true;
    button.textContent = "Сохранение...";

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
    button.disabled = false;
    button.textContent = "Завершить испытание";
  }
}

// ---------- ОТОБРАЖЕНИЕ РЕЗУЛЬТАТОВ ----------

function showResults(result) {
  const container = $("results");
  container.innerHTML = "";

  const results = result.results || [];

  results.forEach(item => {
    const row = document.createElement("div");

    let statusClass = "fail";

    if (item.status === "Зелёный") {
      statusClass = "pass";
    } else if (item.status === "Жёлтый") {
      statusClass = "repeat";
    }

    row.className = `result-row ${statusClass}`;

    const title = document.createElement("strong");
    title.textContent = item.serial;

    const details = document.createElement("p");

    details.textContent =
      `Объём: ${item.volume} м³ | ` +
      `Отклонение: ${item.deviationLiters} л | ` +
      `Погрешность: ${item.errorPercent}% | ` +
      `Оценка: ${item.status}`;

    row.append(title, details);
    container.appendChild(row);
  });
}

// ---------- КНОПКИ ----------

$("addMeter").addEventListener("click", addMeter);
$("startCamera").addEventListener("click", startCamera);
$("stopCamera").addEventListener("click", stopCamera);
$("finishTest").addEventListener("click", finishTest);

$("scanReference").addEventListener("click", () => {
  alert("Автоматическое распознавание эталона подключим следующим этапом.");
});

// ---------- ЗАПУСК ----------

addMeter();
loadInitialData();
