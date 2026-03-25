import { initializeApp } from "https://www.gstatic.com/firebasejs/12.11.0/firebase-app.js";
import { getAnalytics } from "https://www.gstatic.com/firebasejs/12.11.0/firebase-analytics.js";
import {
  collection,
  deleteDoc,
  doc,
  getFirestore,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  writeBatch,
} from "https://www.gstatic.com/firebasejs/12.11.0/firebase-firestore.js";
import { getAI, getGenerativeModel, GoogleAIBackend } from "https://www.gstatic.com/firebasejs/12.11.0/firebase-ai.js";

const firebaseConfig = {
  apiKey: "AIzaSyB3F6zoEnDIyUtiqMu1Y6gjy7ENeYYWoQg",
  authDomain: "app-du-lieu.firebaseapp.com",
  projectId: "app-du-lieu",
  storageBucket: "app-du-lieu.firebasestorage.app",
  messagingSenderId: "349352694688",
  appId: "1:349352694688:web:77ce9067dd62afae1bcac5",
  measurementId: "G-0GG0ZENS4H",
};

const COLLECTION_NAME = "knowledge_entries";
const AI_MODEL_NAME = "gemini-2.5-flash";
const MIN_CHAT_SCORE = 0.26;
const RECORD_TYPES = new Set(["birthday", "task", "event", "note"]);
const STATUS_TYPES = new Set(["planned", "todo", "done", "info"]);
const STOP_WORDS = new Set([
  "la",
  "lam",
  "cho",
  "cua",
  "toi",
  "minh",
  "nay",
  "thang",
  "tuan",
  "ngay",
  "viec",
  "can",
  "da",
  "xong",
  "nho",
  "sau",
  "trong",
  "nhung",
  "mot",
  "noi",
  "dung",
  "ghi",
  "chu",
  "ve",
  "voi",
  "anh",
  "chi",
  "em",
  "me",
  "ba",
  "bo",
  "va",
  "thi",
]);

const firebaseApp = initializeApp(firebaseConfig);

try {
  getAnalytics(firebaseApp);
} catch {
  // Analytics can be unavailable in local or unsupported environments.
}

const db = getFirestore(firebaseApp);
const collectionRef = collection(db, COLLECTION_NAME);

let aiModel = null;
let aiCapabilityStatus = "fallback";

try {
  const ai = getAI(firebaseApp, { backend: new GoogleAIBackend() });
  aiModel = getGenerativeModel(ai, { model: AI_MODEL_NAME });
  aiCapabilityStatus = "ready";
} catch {
  aiModel = null;
  aiCapabilityStatus = "fallback";
}

const state = {
  entries: [],
  selectedId: null,
  chatOpen: false,
  chatMessages: [],
};

const refs = {};

document.addEventListener("DOMContentLoaded", () => {
  bindRefs();
  bindEvents();
  bootstrapUi();
});

function bindRefs() {
  refs.entryCount = document.getElementById("entryCount");
  refs.birthdayCount = document.getElementById("birthdayCount");
  refs.birthdayHint = document.getElementById("birthdayHint");
  refs.completedCount = document.getElementById("completedCount");
  refs.completedHint = document.getElementById("completedHint");
  refs.listMeta = document.getElementById("listMeta");
  refs.entryGrid = document.getElementById("entryGrid");
  refs.searchInput = document.getElementById("searchInput");
  refs.clearSearchBtn = document.getElementById("clearSearchBtn");
  refs.newEntryBtn = document.getElementById("newEntryBtn");
  refs.exportBtn = document.getElementById("exportBtn");
  refs.importBtn = document.getElementById("importBtn");
  refs.importInput = document.getElementById("importInput");
  refs.statusText = document.getElementById("statusText");
  refs.statusBar = refs.statusText.closest(".status-bar");
  refs.editorDialog = document.getElementById("editorDialog");
  refs.entryForm = document.getElementById("entryForm");
  refs.dialogTitle = document.getElementById("dialogTitle");
  refs.dialogMeta = document.getElementById("dialogMeta");
  refs.rawInput = document.getElementById("rawInput");
  refs.titleInput = document.getElementById("titleInput");
  refs.summaryInput = document.getElementById("summaryInput");
  refs.recordTypeInput = document.getElementById("recordTypeInput");
  refs.statusInput = document.getElementById("statusInput");
  refs.personNameInput = document.getElementById("personNameInput");
  refs.tagsInput = document.getElementById("tagsInput");
  refs.eventDateInput = document.getElementById("eventDateInput");
  refs.dueDateInput = document.getElementById("dueDateInput");
  refs.completedAtInput = document.getElementById("completedAtInput");
  refs.classifyBtn = document.getElementById("classifyBtn");
  refs.copyEntryBtn = document.getElementById("copyEntryBtn");
  refs.deleteBtn = document.getElementById("deleteBtn");
  refs.closeDialogBtn = document.getElementById("closeDialogBtn");
  refs.closeFooterBtn = document.getElementById("closeFooterBtn");
  refs.chatLauncher = document.getElementById("chatLauncher");
  refs.chatWidget = document.getElementById("chatWidget");
  refs.closeChatBtn = document.getElementById("closeChatBtn");
  refs.chatMessages = document.getElementById("chatMessages");
  refs.chatForm = document.getElementById("chatForm");
  refs.chatInput = document.getElementById("chatInput");
}

function bindEvents() {
  refs.searchInput.addEventListener("input", render);
  refs.clearSearchBtn.addEventListener("click", clearSearch);
  refs.newEntryBtn.addEventListener("click", openCreateDialog);
  refs.exportBtn.addEventListener("click", exportEntries);
  refs.importBtn.addEventListener("click", () => refs.importInput.click());
  refs.importInput.addEventListener("change", importEntries);
  refs.entryGrid.addEventListener("click", handleEntryActions);
  refs.entryForm.addEventListener("submit", saveEntry);
  refs.classifyBtn.addEventListener("click", classifyCurrentDraft);
  refs.copyEntryBtn.addEventListener("click", copySelectedEntry);
  refs.deleteBtn.addEventListener("click", deleteSelectedEntry);
  refs.closeDialogBtn.addEventListener("click", closeDialog);
  refs.closeFooterBtn.addEventListener("click", closeDialog);
  refs.chatLauncher.addEventListener("click", toggleChat);
  refs.closeChatBtn.addEventListener("click", closeChat);
  refs.chatForm.addEventListener("submit", handleChatSubmit);

  refs.editorDialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeDialog();
  });
}

function bootstrapUi() {
  seedWelcomeMessages();
  renderChatMessages();
  subscribeEntries();
  if (aiCapabilityStatus === "ready") {
    setStatus("AI da san sang cho phan loai va goi y cau tra loi.", "success");
  } else {
    setStatus("AI chua san sang. App se tam dung bo phan loai theo luat de van dung duoc.", "neutral");
  }
}

function subscribeEntries() {
  const entriesQuery = query(collectionRef, orderBy("updated_at", "desc"));
  onSnapshot(
    entriesQuery,
    (snapshot) => {
      state.entries = snapshot.docs.map((entry) => normalizeEntry(entry));
      render();
      setStatus(
        state.entries.length
          ? `Da dong bo ${state.entries.length} muc du lieu tu Firebase.`
          : "Chua co du lieu nao. Hay them muc dau tien.",
        state.entries.length ? "success" : "neutral",
      );
    },
    (error) => {
      setStatus(`Khong the ket noi Firestore: ${error.message}`, "error");
    },
  );
}

function normalizeEntry(entry) {
  const raw = entry.data() || {};
  return {
    id: entry.id,
    title: String(raw.title || "").trim(),
    summary: String(raw.summary || "").trim(),
    raw_input: String(raw.raw_input || raw.content || "").trim(),
    record_type: sanitizeRecordType(raw.record_type),
    person_name: String(raw.person_name || "").trim(),
    event_date: sanitizeDateOnly(raw.event_date),
    due_date: sanitizeDateOnly(raw.due_date),
    completed_at: sanitizeDateOnly(raw.completed_at),
    status: sanitizeStatus(raw.status),
    tags: normalizeStringArray(raw.tags || raw.keywords),
    ai_source: String(raw.ai_source || "legacy").trim(),
    created_at: Number(raw.created_at || raw.updated_at || Date.now()),
    updated_at: Number(raw.updated_at || Date.now()),
  };
}

function render() {
  const filteredEntries = getFilteredEntries();
  refs.entryCount.textContent = `${state.entries.length} muc`;
  refs.listMeta.textContent = `${filteredEntries.length} muc hien thi / ${state.entries.length} muc luu tru`;
  renderOverview();
  renderEntryGrid(filteredEntries);
}

function renderOverview() {
  const monthBirthdays = getBirthdaysForMonth(getCurrentDate().getMonth() + 1);
  const completedTasks = getCompletedTasksThisWeek();

  refs.birthdayCount.textContent = `${monthBirthdays.length} nguoi`;
  refs.birthdayHint.textContent = monthBirthdays.length
    ? monthBirthdays.slice(0, 3).map((entry) => `${entry.person_name || entry.title} ${formatShortDate(entry.event_date)}`).join(" · ")
    : "Chua co du lieu sinh nhat trong thang hien tai.";

  refs.completedCount.textContent = `${completedTasks.length} viec`;
  refs.completedHint.textContent = completedTasks.length
    ? completedTasks.slice(0, 3).map((entry) => entry.title).join(" · ")
    : "Ban chua danh dau viec nao hoan thanh trong tuan nay.";
}

function getFilteredEntries() {
  const keyword = normalizeText(refs.searchInput.value);
  if (!keyword) {
    return [...state.entries];
  }

  return state.entries.filter((entry) => {
    const haystack = normalizeText([
      entry.title,
      entry.summary,
      entry.raw_input,
      entry.person_name,
      entry.record_type,
      entry.status,
      entry.tags.join(" "),
      entry.event_date,
      entry.due_date,
      entry.completed_at,
    ].join(" "));
    return haystack.includes(keyword);
  });
}

function renderEntryGrid(entries) {
  if (!entries.length) {
    refs.entryGrid.innerHTML = '<div class="empty-state">Khong co du lieu phu hop voi bo loc hien tai.</div>';
    return;
  }

  refs.entryGrid.innerHTML = entries
    .map((entry) => {
      const typeLabel = getRecordTypeLabel(entry.record_type);
      const statusLabel = getStatusLabel(entry.status);
      const relevantDate = getRelevantDateLabel(entry);
      const tagHtml = entry.tags
        .slice(0, 5)
        .map((tag) => `<span class="keyword-chip">${escapeHtml(tag)}</span>`)
        .join("");

      return `
        <article class="entry-card ${entry.id === state.selectedId ? "is-selected" : ""}">
          <div class="entry-head">
            <div>
              <div class="meta-row">
                <span class="meta-chip type-${escapeHtml(entry.record_type)}">${escapeHtml(typeLabel)}</span>
                <span class="meta-chip">${escapeHtml(statusLabel)}</span>
                ${relevantDate ? `<span class="meta-chip">${escapeHtml(relevantDate)}</span>` : ""}
              </div>
              <h3 class="entry-title">${escapeHtml(entry.title || "Khong co tieu de")}</h3>
              <p class="entry-meta">${escapeHtml(entry.person_name || "Khong gan nguoi cu the")}</p>
            </div>
            <div class="entry-actions">
              <button class="btn btn-secondary" type="button" data-action="ask" data-id="${entry.id}">Hoi</button>
              <button class="btn btn-ghost" type="button" data-action="edit" data-id="${entry.id}">Sua</button>
              <button class="btn btn-danger" type="button" data-action="delete" data-id="${entry.id}">Xoa</button>
            </div>
          </div>
          <p class="entry-copy">${escapeHtml(entry.summary || entry.raw_input || "Chua co tom tat.")}</p>
          <p class="entry-raw">${escapeHtml(entry.raw_input || "")}</p>
          <div class="keyword-row">${tagHtml || '<span class="keyword-chip">Chua co tag</span>'}</div>
        </article>
      `;
    })
    .join("");
}

function openCreateDialog() {
  state.selectedId = null;
  refs.entryForm.reset();
  refs.dialogTitle.textContent = "Them muc moi";
  refs.dialogMeta.textContent = "Hay nhap mot thong tin tu nhien. AI se goi y cach luu tru.";
  refs.deleteBtn.hidden = true;
  refs.copyEntryBtn.hidden = true;
  showDialog();
  refs.rawInput.focus();
}

function openEditDialog(id) {
  const entry = getEntryById(id);
  if (!entry) {
    setStatus("Khong tim thay muc can sua.", "error");
    return;
  }

  state.selectedId = id;
  refs.rawInput.value = entry.raw_input;
  refs.titleInput.value = entry.title;
  refs.summaryInput.value = entry.summary;
  refs.recordTypeInput.value = entry.record_type;
  refs.statusInput.value = entry.status;
  refs.personNameInput.value = entry.person_name;
  refs.tagsInput.value = entry.tags.join(", ");
  refs.eventDateInput.value = entry.event_date;
  refs.dueDateInput.value = entry.due_date;
  refs.completedAtInput.value = entry.completed_at;
  refs.dialogTitle.textContent = "Chinh sua muc da luu";
  refs.dialogMeta.textContent = `Dang chinh sua "${entry.title}". Ban co the sua tay hoac bam phan tich lai.`;
  refs.deleteBtn.hidden = false;
  refs.copyEntryBtn.hidden = false;
  showDialog();
  refs.rawInput.focus();
}

function showDialog() {
  if (!refs.editorDialog.open) {
    refs.editorDialog.showModal();
  }
}

function closeDialog() {
  if (refs.editorDialog.open) {
    refs.editorDialog.close();
  }
}

async function classifyCurrentDraft() {
  const rawInput = refs.rawInput.value.trim();
  if (!rawInput) {
    setStatus("Hay nhap noi dung goc truoc khi phan tich.", "error");
    refs.rawInput.focus();
    return;
  }

  setStatus(
    aiCapabilityStatus === "ready"
      ? "Dang phan tich bang AI..."
      : "AI chua san sang, dang dung bo quy tac du phong de phan loai...",
    "neutral",
  );

  const classification = await classifyRecord(rawInput);
  applyClassificationToForm(classification, false);
  setStatus(
    classification.ai_source === "gemini"
      ? "Da dien goi y bang AI. Ban co the sua truoc khi luu."
      : "Da dien goi y bang bo quy tac du phong. Khi bat duoc AI, ket qua se thong minh hon.",
    "success",
  );
}

async function saveEntry(event) {
  event.preventDefault();

  const rawInput = refs.rawInput.value.trim();
  if (!rawInput) {
    setStatus("Ban can nhap noi dung goc.", "error");
    refs.rawInput.focus();
    return;
  }

  const existingEntry = state.selectedId ? getEntryById(state.selectedId) : null;
  const manualValues = readFormValues();

  setStatus(
    aiCapabilityStatus === "ready"
      ? "Dang phan tich va luu du lieu..."
      : "Dang luu du lieu voi bo phan loai du phong...",
    "neutral",
  );

  const classification = await classifyRecord(rawInput);
  const payload = buildPayload(rawInput, manualValues, classification, existingEntry);

  try {
    const isUpdate = Boolean(state.selectedId);
    const docRef = isUpdate ? doc(db, COLLECTION_NAME, state.selectedId) : doc(collectionRef);
    await setDoc(docRef, payload, { merge: true });
    state.selectedId = docRef.id;
    closeDialog();
    setStatus(isUpdate ? `Da cap nhat "${payload.title}".` : `Da them "${payload.title}".`, "success");
  } catch (error) {
    setStatus(`Khong the luu du lieu: ${error.message}`, "error");
  }
}

function readFormValues() {
  return {
    title: refs.titleInput.value.trim(),
    summary: refs.summaryInput.value.trim(),
    record_type: sanitizeRecordType(refs.recordTypeInput.value, ""),
    status: sanitizeStatus(refs.statusInput.value, ""),
    person_name: refs.personNameInput.value.trim(),
    tags: parseList(refs.tagsInput.value),
    event_date: sanitizeDateOnly(refs.eventDateInput.value),
    due_date: sanitizeDateOnly(refs.dueDateInput.value),
    completed_at: sanitizeDateOnly(refs.completedAtInput.value),
  };
}

function buildPayload(rawInput, manualValues, classification, existingEntry) {
  const createdAt = existingEntry?.created_at || Date.now();
  const recordType = manualValues.record_type || classification.record_type || "note";
  const status = manualValues.status || classification.status || deriveDefaultStatus(recordType);
  const eventDate = manualValues.event_date || classification.event_date || "";
  const dueDate = manualValues.due_date || classification.due_date || "";
  const completedAt = manualValues.completed_at || classification.completed_at || "";
  const title = manualValues.title || classification.title || createTitleFromRaw(rawInput, recordType, "");
  const summary = manualValues.summary || classification.summary || createSummary(rawInput);
  const personName = manualValues.person_name || classification.person_name || "";
  const tags = manualValues.tags.length ? manualValues.tags : classification.tags;

  return {
    title: limitText(title, 180),
    summary: limitText(summary, 400),
    raw_input: rawInput,
    record_type: recordType,
    person_name: limitText(personName, 120),
    event_date: eventDate,
    due_date: dueDate,
    completed_at: status === "done" ? completedAt || todayIsoDate() : completedAt,
    status,
    tags: tags.slice(0, 12),
    ai_source: classification.ai_source,
    created_at: createdAt,
    updated_at: Date.now(),
  };
}

async function deleteSelectedEntry() {
  if (!state.selectedId) {
    return;
  }
  await deleteEntryById(state.selectedId);
}

async function deleteEntryById(id) {
  const entry = getEntryById(id);
  if (!entry) {
    return;
  }

  const approved = window.confirm(`Xoa muc "${entry.title}"?`);
  if (!approved) {
    return;
  }

  try {
    await deleteDoc(doc(db, COLLECTION_NAME, id));
    if (state.selectedId === id) {
      state.selectedId = null;
      closeDialog();
    }
    setStatus(`Da xoa "${entry.title}".`, "success");
  } catch (error) {
    setStatus(`Khong the xoa du lieu: ${error.message}`, "error");
  }
}

async function copySelectedEntry() {
  const entry = getEntryById(state.selectedId);
  if (!entry) {
    return;
  }

  try {
    await navigator.clipboard.writeText(JSON.stringify(entry, null, 2));
    setStatus(`Da sao chep JSON cua "${entry.title}".`, "success");
  } catch (error) {
    setStatus(`Khong the sao chep: ${error.message}`, "error");
  }
}

function exportEntries() {
  try {
    const payload = JSON.stringify(state.entries, null, 2);
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `personal-records-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    setStatus("Da xuat du lieu JSON.", "success");
  } catch (error) {
    setStatus(`Khong the xuat JSON: ${error.message}`, "error");
  }
}

async function importEntries(event) {
  const [file] = event.target.files || [];
  refs.importInput.value = "";

  if (!file) {
    return;
  }

  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed)) {
      throw new Error("File JSON phai la mot mang.");
    }

    const normalized = await Promise.all(parsed.map((entry, index) => normalizeImportedEntry(entry, index)));
    const batch = writeBatch(db);
    normalized.forEach((entry) => {
      const docRef = entry.id ? doc(db, COLLECTION_NAME, String(entry.id)) : doc(collectionRef);
      batch.set(docRef, entry);
    });
    await batch.commit();
    setStatus(`Da nhap ${normalized.length} muc tu file JSON.`, "success");
  } catch (error) {
    setStatus(`Khong the nhap JSON: ${error.message}`, "error");
  }
}

async function normalizeImportedEntry(entry, index) {
  if (entry && typeof entry === "object" && "raw_input" in entry && "record_type" in entry) {
    return {
      id: entry.id ? String(entry.id) : "",
      title: limitText(String(entry.title || "").trim(), 180) || `Muc ${index + 1}`,
      summary: limitText(String(entry.summary || "").trim(), 400),
      raw_input: String(entry.raw_input || "").trim(),
      record_type: sanitizeRecordType(entry.record_type),
      person_name: limitText(String(entry.person_name || "").trim(), 120),
      event_date: sanitizeDateOnly(entry.event_date),
      due_date: sanitizeDateOnly(entry.due_date),
      completed_at: sanitizeDateOnly(entry.completed_at),
      status: sanitizeStatus(entry.status),
      tags: normalizeStringArray(entry.tags),
      ai_source: String(entry.ai_source || "import").trim(),
      created_at: Number(entry.created_at || Date.now()),
      updated_at: Date.now(),
    };
  }

  const rawInput = [
    entry?.title || entry?.name || "",
    entry?.summary || "",
    entry?.answer || "",
    entry?.content || "",
  ]
    .filter(Boolean)
    .join(". ")
    .trim();

  if (!rawInput) {
    throw new Error(`Muc ${index + 1} khong co noi dung de nhap.`);
  }

  const classification = await classifyRecord(rawInput);
  return {
    id: entry?.id ? String(entry.id) : "",
    ...buildPayload(rawInput, { title: "", summary: "", record_type: "", status: "", person_name: "", tags: [], event_date: "", due_date: "", completed_at: "" }, classification, null),
  };
}

async function handleChatSubmit(event) {
  event.preventDefault();
  const question = refs.chatInput.value.trim();
  if (!question) {
    refs.chatInput.focus();
    return;
  }

  pushMessage("user", question);
  refs.chatInput.value = "";

  const structuredResponse = answerStructuredQuestion(question);
  if (structuredResponse) {
    pushMessage("bot", structuredResponse.text, structuredResponse.meta);
    return;
  }

  const candidates = retrieveCandidateEntries(question, state.entries);
  if (!candidates.length) {
    pushMessage(
      "bot",
      "Minh chua tim thay du lieu phu hop. Ban thu hoi ro hon theo ten nguoi, ngay thang hoac tu khoa lien quan.",
      { source: "unknown", score: 0 },
    );
    return;
  }

  const aiAnswer = await answerWithAiContext(question, candidates);
  if (aiAnswer) {
    pushMessage("bot", aiAnswer, {
      source: candidates.slice(0, 3).map((entry) => entry.title).join(", "),
      score: candidates[0].score,
    });
    return;
  }

  const best = candidates[0];
  pushMessage(
    "bot",
    [best.summary || best.raw_input, formatEntryDetails(best)].filter(Boolean).join("\n\n"),
    { source: best.title, score: best.score },
  );
}

function answerStructuredQuestion(question) {
  const normalized = normalizeText(question);
  const month = extractTargetMonth(question);

  if (normalized.includes("sinh nhat") && month) {
    const birthdays = getBirthdaysForMonth(month);
    const monthLabel = `thang ${month}`;
    if (!birthdays.length) {
      return {
        text: `${monthLabel} hien chua co sinh nhat nao trong kho du lieu.`,
        meta: { source: "structured", score: 1 },
      };
    }

    const lines = birthdays
      .sort((left, right) => String(left.event_date).localeCompare(String(right.event_date)))
      .map((entry) => `- ${entry.person_name || entry.title}: ${formatShortDate(entry.event_date)}`);
    return {
      text: `${monthLabel} co ${birthdays.length} sinh nhat:\n${lines.join("\n")}`,
      meta: { source: "structured", score: 1 },
    };
  }

  if (normalized.includes("tuan nay") && hasCompletedTaskIntent(normalized)) {
    const tasks = getCompletedTasksThisWeek();
    if (!tasks.length) {
      return {
        text: "Tuan nay ban chua danh dau viec nao la da xong.",
        meta: { source: "structured", score: 1 },
      };
    }

    const lines = tasks
      .sort((left, right) => String(right.completed_at || right.updated_at).localeCompare(String(left.completed_at || left.updated_at)))
      .map((entry) => `- ${entry.title}${entry.completed_at ? ` (${formatShortDate(entry.completed_at)})` : ""}`);
    return {
      text: `Tuan nay ban da lam xong ${tasks.length} viec:\n${lines.join("\n")}`,
      meta: { source: "structured", score: 1 },
    };
  }

  return null;
}

function retrieveCandidateEntries(question, entries) {
  const normalizedQuestion = normalizeText(question);
  if (!normalizedQuestion) {
    return [];
  }

  return entries
    .map((entry) => {
      const corpus = normalizeText([
        entry.title,
        entry.summary,
        entry.raw_input,
        entry.person_name,
        entry.record_type,
        entry.status,
        entry.tags.join(" "),
      ].join(" "));
      const score = calculateCosineSimilarity(normalizedQuestion, corpus) * 0.62
        + calculateSimilarity(normalizedQuestion, corpus) * 0.28
        + (hasDirectPhraseMatch(normalizedQuestion, entry) ? 0.18 : 0);
      return { ...entry, score };
    })
    .filter((entry) => entry.score >= MIN_CHAT_SCORE)
    .sort((left, right) => right.score - left.score)
    .slice(0, 5);
}

async function answerWithAiContext(question, candidates) {
  if (!aiModel) {
    return "";
  }

  try {
    const contextPayload = candidates.map((entry) => ({
      title: entry.title,
      summary: entry.summary,
      raw_input: entry.raw_input,
      record_type: entry.record_type,
      person_name: entry.person_name,
      event_date: entry.event_date,
      due_date: entry.due_date,
      completed_at: entry.completed_at,
      status: entry.status,
      tags: entry.tags,
    }));

    const prompt = [
      "Ban la tro ly tra cuu du lieu ca nhan.",
      `Hom nay la ${todayIsoDate()}.`,
      "Chi duoc tra loi dua tren du lieu duoc cung cap ben duoi. Khong tu them su that.",
      "Neu du lieu khong du, hay noi ro la khong thay du lieu phu hop.",
      "Tra loi bang tieng Viet, ngan gon, de doc.",
      `Cau hoi: ${question}`,
      `Du lieu: ${JSON.stringify(contextPayload)}`,
    ].join("\n");

    const result = await aiModel.generateContent(prompt);
    const text = result.response.text().trim();
    return text;
  } catch {
    return "";
  }
}

async function classifyRecord(rawInput) {
  const heuristic = classifyHeuristically(rawInput);
  if (!aiModel) {
    return heuristic;
  }

  try {
    const prompt = [
      "Ban la bo phan loai du lieu ca nhan.",
      `Hom nay la ${todayIsoDate()}.`,
      "Hay tra ve duy nhat mot JSON object hop le, khong markdown, khong giai thich.",
      "Schema:",
      JSON.stringify({
        title: "string",
        summary: "string",
        record_type: "birthday | task | event | note",
        person_name: "string",
        event_date: "YYYY-MM-DD | ''",
        due_date: "YYYY-MM-DD | ''",
        completed_at: "YYYY-MM-DD | ''",
        status: "planned | todo | done | info",
        tags: ["string"],
      }),
      "Quy tac:",
      "- birthday dung cho sinh nhat.",
      "- task dung cho viec can lam hoac da lam xong.",
      "- event dung cho lich hen, hop, su kien co thoi gian.",
      "- note dung cho ghi chu thong tin chung.",
      "- Neu co ngay dang dd/mm ma khong co nam thi dung nam hien tai.",
      "- title ngan gon, summary 1 cau, tags 3-8 muc neu hop ly.",
      `Noi dung nguoi dung: ${JSON.stringify(rawInput)}`,
    ].join("\n");

    const result = await aiModel.generateContent(prompt);
    const parsed = parseJsonFromModelText(result.response.text());
    const normalized = sanitizeClassification(parsed, heuristic);
    normalized.ai_source = "gemini";
    return normalized;
  } catch {
    return heuristic;
  }
}

function classifyHeuristically(rawInput) {
  const normalized = normalizeText(rawInput);
  const foundDate = extractDateFromText(rawInput);
  const isBirthday = normalized.includes("sinh nhat");
  const isDoneTask = /(da xong|hoan thanh|lam xong|xong roi|done|da lam)/.test(normalized);
  const isTodoTask = /(can |phai |todo|viec can|nhac|nho|can lam|phai lam|chua xong)/.test(`${normalized} `);
  const isEvent = /(hop|gap|lich|su kien|hen|tham du|di .+ vao)/.test(normalized);

  let recordType = "note";
  if (isBirthday) {
    recordType = "birthday";
  } else if (isDoneTask || isTodoTask) {
    recordType = "task";
  } else if (isEvent || foundDate) {
    recordType = "event";
  }

  let status = deriveDefaultStatus(recordType);
  if (recordType === "task" && isDoneTask) {
    status = "done";
  } else if (recordType === "task" && isTodoTask) {
    status = "todo";
  }

  const personName = extractPersonName(rawInput, recordType);
  const title = createTitleFromRaw(rawInput, recordType, personName);
  const summary = createSummary(rawInput);
  const tags = extractTags(rawInput, recordType, personName);

  return {
    title,
    summary,
    record_type: recordType,
    person_name: personName,
    event_date: recordType === "birthday" || recordType === "event" ? foundDate : "",
    due_date: recordType === "task" && status !== "done" ? foundDate : "",
    completed_at: recordType === "task" && status === "done" ? foundDate || todayIsoDate() : "",
    status,
    tags,
    ai_source: "heuristic",
  };
}

function sanitizeClassification(value, fallback) {
  const safe = {
    title: limitText(String(value?.title || fallback.title || "").trim(), 180),
    summary: limitText(String(value?.summary || fallback.summary || "").trim(), 400),
    record_type: sanitizeRecordType(value?.record_type, fallback.record_type),
    person_name: limitText(String(value?.person_name || fallback.person_name || "").trim(), 120),
    event_date: sanitizeDateOnly(value?.event_date || fallback.event_date),
    due_date: sanitizeDateOnly(value?.due_date || fallback.due_date),
    completed_at: sanitizeDateOnly(value?.completed_at || fallback.completed_at),
    status: sanitizeStatus(value?.status, fallback.status),
    tags: normalizeStringArray(value?.tags || fallback.tags).slice(0, 12),
    ai_source: "heuristic",
  };

  if (!safe.title) {
    safe.title = fallback.title || createTitleFromRaw("", safe.record_type, safe.person_name);
  }
  if (!safe.summary) {
    safe.summary = fallback.summary;
  }
  return safe;
}

function applyClassificationToForm(classification, preserveFilledFields) {
  if (!preserveFilledFields || !refs.titleInput.value.trim()) {
    refs.titleInput.value = classification.title || "";
  }
  if (!preserveFilledFields || !refs.summaryInput.value.trim()) {
    refs.summaryInput.value = classification.summary || "";
  }
  if (!preserveFilledFields || !refs.recordTypeInput.value) {
    refs.recordTypeInput.value = classification.record_type || "";
  }
  if (!preserveFilledFields || !refs.statusInput.value) {
    refs.statusInput.value = classification.status || "";
  }
  if (!preserveFilledFields || !refs.personNameInput.value.trim()) {
    refs.personNameInput.value = classification.person_name || "";
  }
  if (!preserveFilledFields || !refs.tagsInput.value.trim()) {
    refs.tagsInput.value = (classification.tags || []).join(", ");
  }
  if (!preserveFilledFields || !refs.eventDateInput.value) {
    refs.eventDateInput.value = classification.event_date || "";
  }
  if (!preserveFilledFields || !refs.dueDateInput.value) {
    refs.dueDateInput.value = classification.due_date || "";
  }
  if (!preserveFilledFields || !refs.completedAtInput.value) {
    refs.completedAtInput.value = classification.completed_at || "";
  }
}

function handleEntryActions(event) {
  const button = event.target.closest("button[data-action]");
  if (!button) {
    return;
  }

  const { action, id } = button.dataset;
  if (!action || !id) {
    return;
  }

  if (action === "edit") {
    openEditDialog(id);
    return;
  }

  if (action === "delete") {
    deleteEntryById(id);
    return;
  }

  if (action === "ask") {
    const entry = getEntryById(id);
    if (!entry) {
      return;
    }
    openChat();
    refs.chatInput.value = entry.title;
    refs.chatInput.focus();
  }
}

function hasDirectPhraseMatch(question, entry) {
  const phrases = [entry.title, entry.person_name, ...entry.tags]
    .map(normalizeText)
    .filter(Boolean);
  return phrases.some((phrase) => phrase.length >= 3 && question.includes(phrase));
}

function getBirthdaysForMonth(month) {
  return state.entries.filter((entry) => entry.record_type === "birthday" && getMonthFromDate(entry.event_date) === month);
}

function getCompletedTasksThisWeek() {
  return state.entries.filter((entry) => {
    if (entry.record_type !== "task" || entry.status !== "done") {
      return false;
    }
    return isDateInCurrentWeek(entry.completed_at || entry.updated_at);
  });
}

function getRelevantDateLabel(entry) {
  if (entry.record_type === "birthday" && entry.event_date) {
    return `Sinh nhat ${formatShortDate(entry.event_date)}`;
  }
  if (entry.record_type === "task" && entry.status === "done" && entry.completed_at) {
    return `Xong ${formatShortDate(entry.completed_at)}`;
  }
  if (entry.record_type === "task" && entry.due_date) {
    return `Han ${formatShortDate(entry.due_date)}`;
  }
  if (entry.event_date) {
    return formatShortDate(entry.event_date);
  }
  return "";
}

function formatEntryDetails(entry) {
  const lines = [];
  if (entry.person_name) {
    lines.push(`Nguoi lien quan: ${entry.person_name}`);
  }
  if (entry.event_date) {
    lines.push(`Ngay su kien: ${formatLongDate(entry.event_date)}`);
  }
  if (entry.due_date) {
    lines.push(`Han can xong: ${formatLongDate(entry.due_date)}`);
  }
  if (entry.completed_at) {
    lines.push(`Ngay hoan thanh: ${formatLongDate(entry.completed_at)}`);
  }
  return lines.join("\n");
}

function seedWelcomeMessages() {
  state.chatMessages = [
    {
      role: "bot",
      text: "Xin chao, ban co the hoi nhu: 'thang nay co nhung sinh nhat nao' hoac 'tuan nay da lam gi'.",
      meta: null,
    },
  ];
}

function pushMessage(role, text, meta = null) {
  state.chatMessages.push({ role, text, meta });
  renderChatMessages();
}

function renderChatMessages() {
  refs.chatMessages.innerHTML = state.chatMessages
    .map((message) => {
      const metaText = message.meta
        ? message.meta.source === "unknown"
          ? "Khong co du lieu vuot nguong khop"
          : `Nguon: ${escapeHtml(message.meta.source)}${typeof message.meta.score === "number" ? ` · Diem: ${message.meta.score.toFixed(2)}` : ""}`
        : "";

      return `
        <div class="message ${message.role}">
          <div>${escapeHtml(message.text).replace(/\n/g, "<br />")}</div>
          ${metaText ? `<div class="message-meta">${metaText}</div>` : ""}
        </div>
      `;
    })
    .join("");

  refs.chatMessages.scrollTop = refs.chatMessages.scrollHeight;
}

function toggleChat() {
  if (state.chatOpen) {
    closeChat();
    return;
  }
  openChat();
}

function openChat() {
  state.chatOpen = true;
  refs.chatWidget.classList.add("is-open");
  refs.chatWidget.setAttribute("aria-hidden", "false");
  refs.chatInput.focus();
}

function closeChat() {
  state.chatOpen = false;
  refs.chatWidget.classList.remove("is-open");
  refs.chatWidget.setAttribute("aria-hidden", "true");
}

function getEntryById(id) {
  return state.entries.find((entry) => entry.id === id) || null;
}

function clearSearch() {
  refs.searchInput.value = "";
  render();
}

function setStatus(message, tone = "neutral") {
  refs.statusText.textContent = message;
  refs.statusBar.classList.remove("is-success", "is-error");
  if (tone === "success") {
    refs.statusBar.classList.add("is-success");
  }
  if (tone === "error") {
    refs.statusBar.classList.add("is-error");
  }
}

function getRecordTypeLabel(type) {
  switch (type) {
    case "birthday":
      return "Sinh nhat";
    case "task":
      return "Cong viec";
    case "event":
      return "Su kien";
    default:
      return "Ghi chu";
  }
}

function getStatusLabel(status) {
  switch (status) {
    case "planned":
      return "Da len lich";
    case "todo":
      return "Can lam";
    case "done":
      return "Da xong";
    default:
      return "Thong tin";
  }
}

function deriveDefaultStatus(recordType) {
  if (recordType === "birthday" || recordType === "event") {
    return "planned";
  }
  if (recordType === "task") {
    return "todo";
  }
  return "info";
}

function sanitizeRecordType(value, fallback = "note") {
  return RECORD_TYPES.has(value) ? value : fallback;
}

function sanitizeStatus(value, fallback = "info") {
  return STATUS_TYPES.has(value) ? value : fallback;
}

function normalizeStringArray(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((item) => String(item || "").trim())
    .filter(Boolean)
    .filter((item, index, items) => items.indexOf(item) === index);
}

function parseList(value) {
  return String(value || "")
    .split(/[\n,]+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .filter((item, index, items) => items.indexOf(item) === index)
    .slice(0, 12);
}

function createTitleFromRaw(rawInput, recordType, personName) {
  const shortText = limitText(rawInput.replace(/\s+/g, " ").trim(), 80);
  if (recordType === "birthday") {
    return personName ? `Sinh nhat ${personName}` : "Lich sinh nhat";
  }
  if (recordType === "task") {
    return shortText || "Cong viec can theo doi";
  }
  if (recordType === "event") {
    return shortText || "Su kien can nho";
  }
  return shortText || "Ghi chu ca nhan";
}

function createSummary(rawInput) {
  const compact = rawInput.replace(/\s+/g, " ").trim();
  return limitText(compact, 180);
}

function extractTags(rawInput, recordType, personName) {
  const words = normalizeText(rawInput)
    .split(" ")
    .filter((word) => word.length >= 3 && !STOP_WORDS.has(word));

  const base = [recordType];
  if (personName) {
    base.push(normalizeText(personName));
  }

  return [...new Set([...base, ...words])].filter(Boolean).slice(0, 8);
}

function extractPersonName(rawInput, recordType) {
  if (recordType === "birthday") {
    const match = rawInput.match(/sinh\s*nh[ạa]t(?:\s+c[ủu]a)?\s+(.+?)(?=\s+(?:l[àa]|v[àa]o|ng[àa]y)\b|[,.]|$)/i);
    if (match?.[1]) {
      return tidyName(match[1]);
    }
  }

  const forMatch = rawInput.match(/(?:cho|cua|gap|goi|nhac|hen)\s+([A-ZÀ-ỴA-Za-zà-ỹ][^,.]+)/u);
  if (forMatch?.[1]) {
    return tidyName(forMatch[1]);
  }

  return "";
}

function tidyName(value) {
  return String(value || "")
    .replace(/^(anh|chi|em|me|ba|bo|chu|bac|co)\s+/i, (prefix) => prefix.trim() + " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractDateFromText(value) {
  const text = String(value || "");
  const currentYear = getCurrentDate().getFullYear();
  const normalized = normalizeText(text);

  if (normalized.includes("hom nay")) {
    return todayIsoDate();
  }

  if (normalized.includes("ngay mai") || normalized.includes("mai")) {
    return offsetIsoDate(1);
  }

  if (normalized.includes("hom qua")) {
    return offsetIsoDate(-1);
  }

  const slashMatch = text.match(/(\d{1,2})\s*[\/.-]\s*(\d{1,2})(?:\s*[\/.-]\s*(\d{2,4}))?/);
  if (slashMatch) {
    const day = Number(slashMatch[1]);
    const month = Number(slashMatch[2]);
    const year = slashMatch[3] ? normalizeYear(Number(slashMatch[3])) : currentYear;
    return toIsoDate(year, month, day);
  }

  const wordMatch = text.match(/ng[aà]y\s*(\d{1,2})\s*th[aá]ng\s*(\d{1,2})(?:\s*n[aă]m\s*(\d{4}))?/i);
  if (wordMatch) {
    const day = Number(wordMatch[1]);
    const month = Number(wordMatch[2]);
    const year = wordMatch[3] ? Number(wordMatch[3]) : currentYear;
    return toIsoDate(year, month, day);
  }

  return "";
}

function normalizeYear(year) {
  if (year < 100) {
    return 2000 + year;
  }
  return year;
}

function toIsoDate(year, month, day) {
  const candidate = new Date(year, month - 1, day);
  if (
    Number.isNaN(candidate.getTime()) ||
    candidate.getFullYear() !== year ||
    candidate.getMonth() !== month - 1 ||
    candidate.getDate() !== day
  ) {
    return "";
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function sanitizeDateOnly(value) {
  if (!value) {
    return "";
  }

  if (typeof value === "number") {
    return formatDateToIso(new Date(value));
  }

  const text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return text;
  }

  return extractDateFromText(text);
}

function todayIsoDate() {
  return formatDateToIso(getCurrentDate());
}

function offsetIsoDate(offsetDays) {
  const date = getCurrentDate();
  date.setDate(date.getDate() + offsetDays);
  return formatDateToIso(date);
}

function getCurrentDate() {
  return new Date();
}

function formatDateToIso(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function formatShortDate(value) {
  const date = parseDateValue(value);
  if (!date) {
    return "";
  }
  return `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function formatLongDate(value) {
  const date = parseDateValue(value);
  if (!date) {
    return "";
  }
  return `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}/${date.getFullYear()}`;
}

function parseDateValue(value) {
  if (!value) {
    return null;
  }
  if (value instanceof Date) {
    return value;
  }
  if (typeof value === "number") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const normalized = sanitizeDateOnly(value);
  if (!normalized) {
    return null;
  }
  const [year, month, day] = normalized.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return Number.isNaN(date.getTime()) ? null : date;
}

function getMonthFromDate(value) {
  const date = parseDateValue(value);
  return date ? date.getMonth() + 1 : 0;
}

function isDateInCurrentWeek(value) {
  const date = parseDateValue(value);
  if (!date) {
    return false;
  }

  const now = getCurrentDate();
  const start = startOfWeek(now);
  const end = new Date(start);
  end.setDate(start.getDate() + 7);
  return date >= start && date < end;
}

function startOfWeek(date) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = start.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  start.setDate(start.getDate() + diff);
  start.setHours(0, 0, 0, 0);
  return start;
}

function extractTargetMonth(question) {
  const normalized = normalizeText(question);
  if (normalized.includes("thang nay")) {
    return getCurrentDate().getMonth() + 1;
  }

  const monthMatch = normalized.match(/thang\s+(\d{1,2})/);
  if (monthMatch) {
    const month = Number(monthMatch[1]);
    if (month >= 1 && month <= 12) {
      return month;
    }
  }

  return 0;
}

function hasCompletedTaskIntent(normalizedQuestion) {
  return /(da lam gi|da lam duoc gi|hoan thanh gi|viec da lam|viec da xong|da xong gi)/.test(normalizedQuestion);
}

function textToFrequencyVector(text) {
  const wordFreq = new Map();
  const words = normalizeText(text).split(/\s+/).filter(Boolean);

  words.forEach((word) => {
    wordFreq.set(word, (wordFreq.get(word) || 0) + 1);
  });

  return wordFreq;
}

function calculateCosineSimilarity(text1, text2) {
  const vector1 = textToFrequencyVector(text1);
  const vector2 = textToFrequencyVector(text2);
  const allWords = new Set([...vector1.keys(), ...vector2.keys()]);

  let dotProduct = 0;
  let normA = 0;
  let normB = 0;

  allWords.forEach((word) => {
    const val1 = vector1.get(word) || 0;
    const val2 = vector2.get(word) || 0;
    dotProduct += val1 * val2;
    normA += val1 * val1;
    normB += val2 * val2;
  });

  if (!normA || !normB) {
    return 0;
  }

  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

function calculateSimilarity(str1, str2) {
  let first = normalizeText(str1);
  let second = normalizeText(str2);

  if (first.length > second.length) {
    const temp = first;
    first = second;
    second = temp;
  }

  const words1 = first.split(" ").filter(Boolean);
  const words2 = second.split(" ").filter(Boolean);
  if (!words1.length || !words2.length) {
    return 0;
  }

  let matches = 0;
  words1.forEach((word) => {
    if (words2.includes(word)) {
      matches += 1;
    }
  });

  return matches / words2.length;
}

function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^a-zA-Z0-9\s/-]/g, " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function parseJsonFromModelText(text) {
  const content = String(text || "").trim();
  const firstBrace = content.indexOf("{");
  const lastBrace = content.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error("Model did not return JSON.");
  }
  return JSON.parse(content.slice(firstBrace, lastBrace + 1));
}

function limitText(value, maxLength) {
  return String(value || "").trim().slice(0, maxLength);
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
