const API_URL = "https://script.google.com/macros/s/AKfycbxo_P_Ty7bVbcdPvnfcksw05bdRuGxeZL8nAkcMtTPBjyUDWNAa-_Gzewj7KyN1PT48-A/exec";

const MAX_METERS = 6;

let cameraStream = null;
let scanActive = false;
let scanFrame = null;
let scanBusy = false;

let executor = "";
let referenceStart = null;
let meters = [];
let scannedSerial = "";

const $ = id => document.getElementById(id);

// ---------- ОБЩИЕ ФУНКЦИИ ----------

function showSection(id) {
  [
    "setupSection",
    "metersSection",
    "runningSection",
    "finishSection",
    "resultsSection"
  ].forEach(sectionId => {
    $(sectionId).classList.add("hidden");
  });

  $(id).classList.remove("hidden");
}

function readNumber(value, label) {
  const cleaned = String(value).trim().replace(",", ".");

  if (cleaned === "") {
    throw new Error("Заполни поле: " + label);
  }

  const number = Number(cleaned);

  if (!Number.isFinite(number) || number < 0) {
    throw new Error("Проверь значение поля: " + label);
  }

  return number;
}

function formatNumber(value) {
  return Number(value).toLocaleString("ru-RU", {
    maximumFractionDigits: 6
  });
}

// ---------- СВЯЗЬ С GOOGLE APPS SCRIPT ----------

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

// ---------- ЭТАП 1: ЭТАЛОН ----------

$("saveReferenceStart").addEventListener("click", () => {
  try {
    executor = $("executor").value.trim();

    if (!executor) {
      throw new Error("Введи имя исполнителя.");
    }

    referenceStart = readNumber(
      $("referenceStart").value,
      "Начальное показание эталона"
    );

    showSection("metersSection");
    updateMeterCounter();

  } catch (error) {
    alert(error.message);
  }
});

// ---------- КАМЕРА ----------

async function startCamera() {
  if (!window.jsQR) {
    alert("Не загрузилась библиотека распознавания QR. Проверь интернет.");
    return;
  }

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    alert("Камера недоступна. Открой приложение через HTTPS.");
    return;
  }

  if (meters.length >= MAX_METERS) {
    alert("Уже добавлено максимальное количество приборов.");
    return;
  }

  stopCamera();

  $("cameraStatus").textContent = "Запрашиваем доступ к камере...";
  $("cameraBox").classList.remove("hidden");
  $("stopCamera").classList.remove("hidden");

  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1280 },
        height: { ideal: 720 }
      }
    });

    const video = $("camera");
    video.srcObject = cameraStream;

    await video.play();

    $("cameraStatus").textContent =
      "Наведите камеру на QR-код водосчётчика.";

    scanActive = true;
    scanBusy = false;

    scanFrame = requestAnimationFrame(scanQrFrame);

  } catch (error) {
    console.error("Ошибка камеры:", error);

    $("cameraStatus").textContent =
      "Не удалось включить камеру: " + error.message;

    stopCamera();
    $("cameraBox").classList.add("hidden");
    $("stopCamera").classList.add("hidden");
  }
}

function stopCamera() {
  scanActive = false;

  if (scanFrame !== null) {
    cancelAnimationFrame(scanFrame);
    scanFrame = null;
  }

  if (cameraStream) {
    cameraStream.getTracks().forEach(track => track.stop());
    cameraStream = null;
  }

  $("camera").srcObject = null;
}

function scanQrFrame() {
  if (!scanActive) return;

  scanFrame = requestAnimationFrame(scanQrFrame);

  if (scanBusy) return;

  const video = $("camera");

  if (!video || video.readyState < 2 || !video.videoWidth) {
    return;
  }

  scanBusy = true;

  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1000 / video.videoWidth);

    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);

    const context = canvas.getContext("2d", {
      willReadFrequently: true
    });

    context.drawImage(video, 0, 0, canvas.width, canvas.height);

    const imageData = context.getImageData(
      0,
      0,
      canvas.width,
      canvas.height
    );

    const code = window.jsQR(
      imageData.data,
      imageData.width,
      imageData.height,
      { inversionAttempts: "attemptBoth" }
    );

    if (code && code.data) {
      handleScannedQr(code.data);
    }

  } catch (error) {
    console.error("Ошибка чтения QR:", error);

  } finally {
    scanBusy = false;
  }
}

// ---------- ОБРАБОТКА QR ----------

function handleScannedQr(value) {
  if (!scanActive) return;

  const serial = String(value).trim();

  if (!serial) return;

  stopCamera();

  const duplicate = meters.some(
    meter => meter.serial.toLowerCase() === serial.toLowerCase()
  );

  if (duplicate) {
    $("cameraStatus").textContent =
      "Этот прибор уже добавлен. Отсканируй другой QR-код.";

    $("cameraBox").classList.add("hidden");
    $("stopCamera").classList.add("hidden");

    alert("Этот серийный номер уже есть в списке.");

    return;
  }

  if (meters.length >= MAX_METERS) {
    alert("Достигнут лимит — 6 приборов.");
    return;
  }

  scannedSerial = serial;

  $("scannedSerial").value = serial;
  $("meterStart").value = "";

  $("cameraPanel").classList.add("hidden");
  $("meterInputPanel").classList.remove("hidden");

  $("meterStart").focus();
}

$("startCamera").addEventListener("click", startCamera);

$("stopCamera").addEventListener("click", () => {
  stopCamera();

  $("cameraBox").classList.add("hidden");
  $("stopCamera").classList.add("hidden");

  $("cameraStatus").textContent = "Камера выключена.";
});

// ---------- ДОБАВЛЕНИЕ ПРИБОРА ----------

$("addScannedMeter").addEventListener("click", () => {
  try {
    if (!scannedSerial) {
      throw new Error("Сначала отсканируй QR-код.");
    }

    const start = readNumber(
      $("meterStart").value,
      "Начальное показание прибора"
    );

    const duplicate = meters.some(
      meter => meter.serial.toLowerCase() === scannedSerial.toLowerCase()
    );

    if (duplicate) {
      throw new Error("Этот прибор уже добавлен.");
    }

    meters.push({
      serial: scannedSerial,
      start: start,
      end: null
    });

    scannedSerial = "";

    $("meterInputPanel").classList.add("hidden");
    $("cameraPanel").classList.remove("hidden");

    $("cameraStatus").textContent =
      "Прибор добавлен. Можно сканировать следующий.";

    renderMeters();
    updateMeterCounter();

    if (meters.length >= MAX_METERS) {
      $("startCamera").disabled = true;
      $("cameraStatus").textContent =
        "Добавлено 6 приборов. Можно начинать прогонку.";
    } else {
      $("startCamera").disabled = false;
    }

  } catch (error) {
    alert(error.message);
  }
});

$("cancelScannedMeter").addEventListener("click", () => {
  scannedSerial = "";

  $("meterInputPanel").classList.add("hidden");
  $("cameraPanel").classList.remove("hidden");

  $("cameraStatus").textContent =
    "Сканирование отменено. Можно попробовать ещё раз.";
});

// ---------- СПИСОК ПРИБОРОВ ----------

function renderMeters() {
  const container = $("metersList");
  container.innerHTML = "";

  meters.forEach((meter, index) => {
    const card = document.createElement("div");
    card.className = "meter-card";

    const title = document.createElement("h3");
    title.textContent = "Прибор №" + (index + 1);

    const serial = document.createElement("div");
    serial.className = "serial";
    serial.textContent = meter.serial;

    const reading = document.createElement("div");
    reading.className = "hint";
    reading.textContent =
      "Начальное показание: " + formatNumber(meter.start) + " м³";

    const removeButton = document.createElement("button");
    removeButton.className = "danger";
    removeButton.textContent = "Удалить прибор";

    removeButton.addEventListener("click", () => {
      if (!confirm("Удалить этот прибор из испытания?")) return;

      meters.splice(index, 1);
      renderMeters();
      updateMeterCounter();

      $("startCamera").disabled = false;
      $("cameraStatus").textContent =
        "Можно сканировать следующий прибор.";
    });

    card.append(title, serial, reading, removeButton);
    container.appendChild(card);
  });

  $("startTest").disabled = meters.length === 0;
}

function updateMeterCounter() {
  $("meterCounter").textContent =
    "Добавлено приборов: " + meters.length + " из " + MAX_METERS;

  $("startTest").disabled = meters.length === 0;
}

// ---------- НАЧАЛО ПРОГОНКИ ----------

$("startTest").addEventListener("click", () => {
  if (meters.length === 0) {
    alert("Сначала добавь хотя бы один прибор.");
    return;
  }

  if (!confirm("Все начальные показания проверены? Начать прогонку?")) {
    return;
  }

  stopCamera();
  showSection("runningSection");
});

// ---------- ЗАВЕРШЕНИЕ ПРОГОНКИ ----------

$("finishRun").addEventListener("click", () => {
  const container = $("finalMetersList");
  container.innerHTML = "";

  meters.forEach((meter, index) => {
    const card = document.createElement("div");
    card.className = "meter-card";

    const title = document.createElement("h3");
    title.textContent = "Прибор №" + (index + 1);

    const serial = document.createElement("div");
    serial.className = "serial";
    serial.textContent = meter.serial;

    const label = document.createElement("label");
    label.textContent = "Конечное показание (м³)";

    const input = document.createElement("input");
    input.type = "text";
    input.inputMode = "decimal";
    input.placeholder = "Введите показание";
    input.id = "meterEnd_" + index;

    card.append(title, serial, label, input);
    container.appendChild(card);
  });

  showSection("finishSection");
});

// ---------- СОХРАНЕНИЕ ИСПЫТАНИЯ ----------

$("saveTest").addEventListener("click", async () => {
  const button = $("saveTest");

  try {
    const referenceEnd = readNumber(
      $("referenceEnd").value,
      "Конечное показание эталона"
    );

    if (referenceEnd <= referenceStart) {
      throw new Error(
        "Конечное показание эталона должно быть больше начального."
      );
    }

    const metersForSave = meters.map((meter, index) => {
      const end = readNumber(
        $("meterEnd_" + index).value,
        "Конечное показание " + meter.serial
      );

      if (end < meter.start) {
        throw new Error(
          "Конечное показание прибора " + meter.serial +
          " меньше начального."
        );
      }

      return {
        serial: meter.serial,
        start: meter.start,
        end: end
      };
    });

    if (!confirm("Сохранить результаты испытания?")) {
      return;
    }

    button.disabled = true;
    button.textContent = "Сохраняем...";

    const result = await apiRequest("saveTest", {
      executor: executor,
      referenceStart: referenceStart,
      referenceEnd: referenceEnd,
      meters: metersForSave
    });

    if (!result.success) {
      throw new Error(
        result.message || "Не удалось сохранить испытание."
      );
    }

    showResults(result);
    showSection("resultsSection");

  } catch (error) {
    alert(error.message);

  } finally {
    button.disabled = false;
    button.textContent = "Сохранить испытание";
  }
});

// ---------- РЕЗУЛЬТАТЫ ----------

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

    row.className = "result-row " + statusClass;

    const title = document.createElement("strong");
    title.textContent = item.serial;

    const details = document.createElement("p");
    details.textContent =
      "Объём: " + item.volume + " м³\n" +
      "Отклонение: " + item.deviationLiters + " л\n" +
      "Погрешность: " + item.errorPercent + "%\n" +
      "Оценка: " + item.status;

    row.append(title, details);
    container.appendChild(row);
  });

  if (results.length === 0) {
    container.textContent =
      "Испытание сохранено, но сервер не вернул список результатов.";
  }
}

// ---------- НОВОЕ ИСПЫТАНИЕ ----------

$("newTest").addEventListener("click", () => {
  if (!confirm("Начать новое испытание?")) return;

  stopCamera();

  executor = "";
  referenceStart = null;
  meters = [];
  scannedSerial = "";

  $("executor").value = "";
  $("referenceStart").value = "";
  $("referenceEnd").value = "";
  $("meterStart").value = "";
  $("scannedSerial").value = "";

  $("metersList").innerHTML = "";
  $("finalMetersList").innerHTML = "";
  $("results").innerHTML = "";

  $("cameraPanel").classList.remove("hidden");
  $("meterInputPanel").classList.add("hidden");

  $("cameraBox").classList.add("hidden");
  $("stopCamera").classList.add("hidden");

  $("startCamera").disabled = false;
  $("cameraStatus").textContent = "Камера выключена.";

  updateMeterCounter();
  showSection("setupSection");
});

// ---------- ЗАПУСК ----------

updateMeterCounter();
