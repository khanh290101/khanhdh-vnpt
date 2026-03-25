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

const firebaseConfig = {
    apiKey: "AIzaSyB3F6zoEnDIyUtiqMu1Y6gjy7ENeYYWoQg",
    authDomain: "app-du-lieu.firebaseapp.com",
    projectId: "app-du-lieu",
    storageBucket: "app-du-lieu.firebasestorage.app",
    messagingSenderId: "349352694688",
    appId: "1:349352694688:web:77ce9067dd62afae1bcac5",
    measurementId: "G-0GG0ZENS4H"
};

const COLLECTION_NAME = "knowledge_entries";
const MIN_CHAT_SCORE = 0.38;

const firebaseApp = initializeApp(firebaseConfig);

try {
  getAnalytics(firebaseApp);
} catch {
  // Analytics can be unavailable in local or unsupported environments.
}

const db = getFirestore(firebaseApp);
const collectionRef = collection(db, COLLECTION_NAME);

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
  refs.titleInput = document.getElementById("titleInput");
  refs.keywordsInput = document.getElementById("keywordsInput");
  refs.questionsInput = document.getElementById("questionsInput");
  refs.answerInput = document.getElementById("answerInput");
  refs.contentInput = document.getElementById("contentInput");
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
          ? `Đã đồng bộ ${state.entries.length} mục tri thức từ Firebase.`
          : "Chưa có mục tri thức nào. Hãy thêm mục đầu tiên.",
        state.entries.length ? "success" : "neutral",
      );
    },
    (error) => {
      setStatus(`Không thể kết nối Firestore: ${error.message}`, "error");
    },
  );
}

function normalizeEntry(entry) {
  const raw = entry.data() || {};
  const title = String(raw.title || "").trim();
  const keywords = normalizeStringArray(raw.keywords);
  const questionExamples = normalizeStringArray(raw.question_examples);
  const answer = String(raw.answer || "").trim();
  const content = String(raw.content || "").trim();

  return {
    id: entry.id,
    title,
    slug: String(raw.slug || createSlug(title)).trim(),
    keywords,
    question_examples: questionExamples,
    answer,
    content,
    updated_at: Number(raw.updated_at || Date.now()),
  };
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

function render() {
  const filteredEntries = getFilteredEntries();
  refs.entryCount.textContent = `${state.entries.length} mục`;
  refs.listMeta.textContent = `${filteredEntries.length} mục hiển thị / ${state.entries.length} mục lưu trữ`;
  renderEntryGrid(filteredEntries);
}

function getFilteredEntries() {
  const keyword = normalizeText(refs.searchInput.value);
  if (!keyword) {
    return [...state.entries];
  }

  return state.entries.filter((entry) => {
    const haystack = normalizeText([
      entry.title,
      entry.keywords.join(" "),
      entry.question_examples.join(" "),
      entry.answer,
      entry.content,
    ].join(" "));
    return haystack.includes(keyword);
  });
}

function renderEntryGrid(entries) {
  if (!entries.length) {
    refs.entryGrid.innerHTML = '<div class="empty-state">Không có dữ liệu phù hợp với bộ lọc hiện tại.</div>';
    return;
  }

  refs.entryGrid.innerHTML = entries
    .map((entry) => {
      const isSelected = entry.id === state.selectedId;
      const questionCount = entry.question_examples.length;
      const keywordHtml = entry.keywords
        .slice(0, 6)
        .map((keyword) => `<span class="keyword-chip">${escapeHtml(keyword)}</span>`)
        .join("");

      return `
        <article class="entry-card ${isSelected ? "is-selected" : ""}">
          <div class="entry-head">
            <div>
              <h3 class="entry-title">${escapeHtml(entry.title)}</h3>
              <p class="entry-meta">${entry.keywords.length} từ khóa · ${questionCount} câu hỏi mẫu</p>
            </div>
            <div class="entry-actions">
              <button class="btn btn-secondary" type="button" data-action="ask" data-id="${entry.id}">Hỏi thử</button>
              <button class="btn btn-ghost" type="button" data-action="edit" data-id="${entry.id}">Sửa</button>
              <button class="btn btn-danger" type="button" data-action="delete" data-id="${entry.id}">Xóa</button>
            </div>
          </div>
          <div class="keyword-row">${keywordHtml || '<span class="keyword-chip">Chưa có từ khóa</span>'}</div>
          <p class="entry-copy">${escapeHtml(entry.answer || entry.content || "Chưa có nội dung trả lời.")}</p>
        </article>
      `;
    })
    .join("");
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
    const previewQuestion = entry.question_examples[0] || entry.keywords[0] || entry.title;
    refs.chatInput.value = previewQuestion;
    refs.chatInput.focus();
  }
}

function openCreateDialog() {
  state.selectedId = null;
  refs.entryForm.reset();
  refs.dialogTitle.textContent = "Thêm mục mới";
  refs.dialogMeta.textContent = "Điền đủ dữ liệu để chatbot có thể tìm câu trả lời tốt hơn.";
  refs.deleteBtn.hidden = true;
  refs.copyEntryBtn.hidden = true;
  showDialog();
  refs.titleInput.focus();
}

function openEditDialog(id) {
  const entry = getEntryById(id);
  if (!entry) {
    setStatus("Không tìm thấy mục cần sửa.", "error");
    return;
  }

  state.selectedId = id;
  refs.titleInput.value = entry.title;
  refs.keywordsInput.value = entry.keywords.join(", ");
  refs.questionsInput.value = entry.question_examples.join("\n");
  refs.answerInput.value = entry.answer;
  refs.contentInput.value = entry.content;
  refs.dialogTitle.textContent = "Chỉnh sửa tri thức";
  refs.dialogMeta.textContent = `Đang chỉnh sửa "${entry.title}".`;
  refs.deleteBtn.hidden = false;
  refs.copyEntryBtn.hidden = false;
  render();
  showDialog();
  refs.titleInput.focus();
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

async function saveEntry(event) {
  event.preventDefault();

  const title = refs.titleInput.value.trim();
  const keywords = parseLineOrCommaList(refs.keywordsInput.value);
  const questionExamples = parseLineOrCommaList(refs.questionsInput.value, true);
  const answer = refs.answerInput.value.trim();
  const content = refs.contentInput.value.trim();
  const slug = createSlug(title);

  if (!title) {
    setStatus("Bạn cần nhập tiêu đề.", "error");
    refs.titleInput.focus();
    return;
  }

  if (!answer) {
    setStatus("Bạn cần nhập câu trả lời chính.", "error");
    refs.answerInput.focus();
    return;
  }

  const duplicate = state.entries.find((entry) => entry.slug === slug && entry.id !== state.selectedId);
  if (duplicate) {
    setStatus("Tiêu đề đang trùng với một mục khác. Hãy đổi tiêu đề.", "error");
    refs.titleInput.focus();
    return;
  }

  const payload = {
    title,
    slug,
    keywords,
    question_examples: questionExamples,
    answer,
    content,
    updated_at: Date.now(),
  };

  try {
    const isUpdate = Boolean(state.selectedId);
    const docRef = isUpdate ? doc(db, COLLECTION_NAME, state.selectedId) : doc(collectionRef);
    await setDoc(docRef, payload, { merge: true });
    state.selectedId = docRef.id;
    closeDialog();
    render();
    setStatus(isUpdate ? `Đã cập nhật "${title}".` : `Đã thêm "${title}".`, "success");
  } catch (error) {
    setStatus(`Không thể lưu dữ liệu: ${error.message}`, "error");
  }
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

  const approved = window.confirm(`Xóa mục "${entry.title}"?`);
  if (!approved) {
    return;
  }

  try {
    await deleteDoc(doc(db, COLLECTION_NAME, id));
    if (state.selectedId === id) {
      state.selectedId = null;
      closeDialog();
    }
    setStatus(`Đã xóa "${entry.title}".`, "success");
  } catch (error) {
    setStatus(`Không thể xóa dữ liệu: ${error.message}`, "error");
  }
}

async function copySelectedEntry() {
  const entry = getEntryById(state.selectedId);
  if (!entry) {
    return;
  }

  try {
    await navigator.clipboard.writeText(JSON.stringify(entry, null, 2));
    setStatus(`Đã sao chép JSON của "${entry.title}".`, "success");
  } catch (error) {
    setStatus(`Không thể sao chép: ${error.message}`, "error");
  }
}

function exportEntries() {
  try {
    const payload = JSON.stringify(state.entries, null, 2);
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `knowledge-entries-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    setStatus("Đã xuất dữ liệu JSON.", "success");
  } catch (error) {
    setStatus(`Không thể xuất JSON: ${error.message}`, "error");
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
      throw new Error("File JSON phải là một mảng.");
    }

    const normalized = parsed.map(normalizeImportedEntry);
    const batch = writeBatch(db);
    normalized.forEach((entry) => {
      const docRef = entry.id ? doc(db, COLLECTION_NAME, String(entry.id)) : doc(collectionRef);
      batch.set(docRef, {
        title: entry.title,
        slug: entry.slug,
        keywords: entry.keywords,
        question_examples: entry.question_examples,
        answer: entry.answer,
        content: entry.content,
        updated_at: Date.now(),
      });
    });
    await batch.commit();
    setStatus(`Đã nhập ${normalized.length} mục từ file JSON.`, "success");
  } catch (error) {
    setStatus(`Không thể nhập JSON: ${error.message}`, "error");
  }
}

function normalizeImportedEntry(entry, index) {
  const title = String(entry?.title || entry?.name || `Mục ${index + 1}`).trim();
  const answer = String(entry?.answer || entry?.content || "").trim();
  if (!answer) {
    throw new Error(`Mục ${index + 1} chưa có câu trả lời hoặc nội dung.`);
  }

  return {
    id: entry?.id ? String(entry.id) : "",
    title,
    slug: createSlug(title),
    keywords: normalizeStringArray(entry?.keywords || []),
    question_examples: normalizeStringArray(entry?.question_examples || entry?.questions || []),
    answer,
    content: String(entry?.content || "").trim(),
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

  const result = findBestAnswer(question, state.entries);
  if (!result) {
    pushMessage(
      "bot",
      "Mình chưa tìm được câu trả lời đủ gần. Bạn hãy bổ sung thêm từ khóa, câu hỏi mẫu hoặc nội dung cho mục tri thức phù hợp.",
      { source: "unknown", score: 0 },
    );
    return;
  }

  const response = [result.entry.answer, result.entry.content].filter(Boolean).join("\n\n");
  pushMessage("bot", response, { source: result.entry.title, score: result.score });
}

function findBestAnswer(question, entries) {
  const questionNormalized = normalizeText(question);
  if (!questionNormalized || !entries.length) {
    return null;
  }

  let bestMatch = null;
  let maxScore = MIN_CHAT_SCORE;

  entries.forEach((entry) => {
    const title = normalizeText(entry.title);
    const keywords = normalizeText(entry.keywords.join(" "));
    const examples = normalizeText(entry.question_examples.join(" "));
    const answer = normalizeText(entry.answer);
    const content = normalizeText(entry.content);

    const queryCorpus = [title, keywords, examples].filter(Boolean).join(" ");
    const contentCorpus = [answer, content].filter(Boolean).join(" ");
    const cosineQuery = calculateCosineSimilarity(questionNormalized, queryCorpus);
    const cosineContent = calculateCosineSimilarity(questionNormalized, contentCorpus);
    const overlap = calculateSimilarity(questionNormalized, [queryCorpus, contentCorpus].join(" "));
    const exactBonus = hasDirectPhraseMatch(questionNormalized, entry) ? 0.18 : 0;

    const score = cosineQuery * 0.56 + cosineContent * 0.16 + overlap * 0.24 + exactBonus;
    if (score > maxScore) {
      maxScore = score;
      bestMatch = { entry, score };
    }
  });

  return bestMatch;
}

function hasDirectPhraseMatch(question, entry) {
  const phrases = [entry.title, ...entry.keywords, ...entry.question_examples]
    .map(normalizeText)
    .filter(Boolean);
  return phrases.some((phrase) => phrase.length >= 3 && question.includes(phrase));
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

function createSlug(value) {
  return normalizeText(value).replace(/\s+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
}

function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^a-zA-Z0-9\s-]/g, " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function parseLineOrCommaList(value, multilineOnly = false) {
  const rawItems = multilineOnly ? String(value).split(/\n+/) : String(value).split(/[\n,]+/);
  return rawItems
    .map((item) => item.trim())
    .filter(Boolean)
    .filter((item, index, items) => items.indexOf(item) === index);
}

function seedWelcomeMessages() {
  state.chatMessages = [
    {
      role: "bot",
      text: "Xin chào, mình có thể trả lời dựa trên kho tri thức bạn đã lưu. Hãy hỏi tự nhiên như người dùng thật.",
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
          ? "Không có mục nào vượt ngưỡng khớp"
          : `Nguồn: ${escapeHtml(message.meta.source)} · Điểm khớp: ${message.meta.score.toFixed(2)}`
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

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
