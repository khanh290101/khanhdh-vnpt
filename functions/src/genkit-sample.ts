import {enableFirebaseTelemetry} from "@genkit-ai/firebase";
import {googleAI} from "@genkit-ai/google-genai";
import {defineSecret} from "firebase-functions/params";
import {genkit, z} from "genkit";

enableFirebaseTelemetry();

export const apiKey = defineSecret("GOOGLE_GENAI_API_KEY");

const ai = genkit({
  plugins: [googleAI()],
});

const recordSchema = z.object({
  title: z.string(),
  summary: z.string(),
  record_type: z.enum(["birthday", "task", "event", "note"]),
  person_name: z.string(),
  event_date: z.string(),
  due_date: z.string(),
  completed_at: z.string(),
  status: z.enum(["planned", "todo", "done", "info"]),
  tags: z.array(z.string()),
  ai_source: z.string(),
});

const candidateSchema = z.object({
  title: z.string(),
  summary: z.string().optional().default(""),
  raw_input: z.string().optional().default(""),
  record_type: z.string().optional().default("note"),
  person_name: z.string().optional().default(""),
  event_date: z.string().optional().default(""),
  due_date: z.string().optional().default(""),
  completed_at: z.string().optional().default(""),
  status: z.string().optional().default("info"),
  tags: z.array(z.string()).optional().default([]),
});

const classifyInputSchema = z.object({
  rawInput: z.string().min(1),
});

const answerInputSchema = z.object({
  question: z.string().min(1),
  candidates: z.array(candidateSchema).max(8),
});

export const classifyRecordFlow = ai.defineFlow(
  {
    name: "classifyRecordFlow",
    inputSchema: classifyInputSchema,
    outputSchema: recordSchema,
  },
  async (input) => {
    const prompt = [
      "Bạn là bộ phân loại dữ liệu cá nhân.",
      `Hôm nay là ${todayIsoDate()}.`,
      "Hãy trả về duy nhất một JSON object hợp lệ, không markdown, không giải thích.",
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
      "Quy tắc:",
      "- birthday dùng cho sinh nhật.",
      "- task dùng cho việc cần làm hoặc đã làm xong.",
      "- event dùng cho lịch hẹn, họp, sự kiện có thời gian.",
      "- note dùng cho ghi chú thông tin chung.",
      "- Nếu có ngày dạng dd/mm mà không có năm thì dùng năm hiện tại.",
      "- title ngắn gọn, summary 1 câu, tags 3-8 mục nếu hợp lý.",
      `Nội dung người dùng: ${JSON.stringify(input.rawInput)}`,
    ].join("\n");

    const response = await ai.generate({
      model: googleAI.model("gemini-2.5-flash"),
      prompt,
      config: {
        temperature: 0.2,
      },
    });

    const parsed = parseJsonBlock(response.text);
    return normalizeClassification(parsed, input.rawInput);
  },
);

export const answerQuestionFlow = ai.defineFlow(
  {
    name: "answerQuestionFlow",
    inputSchema: answerInputSchema,
    outputSchema: z.object({
      answer: z.string(),
    }),
  },
  async (input) => {
    const prompt = [
      "Bạn là trợ lý tra cứu dữ liệu cá nhân.",
      `Hôm nay là ${todayIsoDate()}.`,
      "Chỉ được trả lời dựa trên dữ liệu được cung cấp bên dưới. Không tự thêm sự thật.",
      "Nếu dữ liệu không đủ thì nói rõ là chưa tìm thấy dữ liệu phù hợp.",
      "Trả lời bằng tiếng Việt, ngắn gọn, dễ đọc.",
      `Câu hỏi: ${input.question}`,
      `Dữ liệu: ${JSON.stringify(input.candidates)}`,
    ].join("\n");

    const response = await ai.generate({
      model: googleAI.model("gemini-2.5-flash"),
      prompt,
      config: {
        temperature: 0.2,
      },
    });

    return {
      answer: response.text.trim(),
    };
  },
);

function parseJsonBlock(text: string): unknown {
  const content = String(text || "").trim();
  const firstBrace = content.indexOf("{");
  const lastBrace = content.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error("Model did not return JSON.");
  }
  return JSON.parse(content.slice(firstBrace, lastBrace + 1));
}

function normalizeClassification(value: unknown, rawInput: string) {
  const data = (value ?? {}) as Record<string, unknown>;
  const recordType = normalizeRecordType(data.record_type);
  const status = normalizeStatus(data.status, recordType);
  const title = truncate(toString(data.title) || createTitleFromRaw(rawInput, recordType, toString(data.person_name)), 180);
  const summary = truncate(toString(data.summary) || truncate(rawInput, 180), 400);

  return {
    title,
    summary,
    record_type: recordType,
    person_name: truncate(toString(data.person_name), 120),
    event_date: normalizeDate(data.event_date),
    due_date: normalizeDate(data.due_date),
    completed_at: normalizeDate(data.completed_at),
    status,
    tags: normalizeTags(data.tags, recordType),
    ai_source: "genkit",
  };
}

function normalizeRecordType(value: unknown): "birthday" | "task" | "event" | "note" {
  if (value === "birthday" || value === "task" || value === "event") {
    return value;
  }
  return "note";
}

function normalizeStatus(value: unknown, recordType: string): "planned" | "todo" | "done" | "info" {
  if (value === "planned" || value === "todo" || value === "done") {
    return value;
  }
  if (recordType === "birthday" || recordType === "event") {
    return "planned";
  }
  if (recordType === "task") {
    return "todo";
  }
  return "info";
}

function normalizeTags(value: unknown, recordType: string): string[] {
  const items = Array.isArray(value) ? value : [];
  const normalized = items
    .map((item) => truncate(toString(item), 40))
    .filter(Boolean)
    .filter((item, index, array) => array.indexOf(item) === index)
    .slice(0, 12);

  if (normalized.length) {
    return normalized;
  }

  return [recordType];
}

function normalizeDate(value: unknown): string {
  const text = toString(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return text;
  }
  return "";
}

function createTitleFromRaw(rawInput: string, recordType: string, personName: string): string {
  const shortText = truncate(rawInput.replace(/\s+/g, " ").trim(), 80);
  if (recordType === "birthday") {
    return personName ? `Sinh nhật ${personName}` : "Lịch sinh nhật";
  }
  if (recordType === "task") {
    return shortText || "Công việc cần theo dõi";
  }
  if (recordType === "event") {
    return shortText || "Sự kiện cần nhớ";
  }
  return shortText || "Ghi chú cá nhân";
}

function truncate(value: string, maxLength: number): string {
  return String(value || "").trim().slice(0, maxLength);
}

function toString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function todayIsoDate(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
