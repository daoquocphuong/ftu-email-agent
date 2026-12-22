"use strict";

const agents = {
  events: "Sự kiện",
  communications: "Truyền thông",
  teaching: "Giảng dạy",
  research: "Nghiên cứu",
  administration: "Hành chính",
};

const byId = (id) => document.getElementById(id);
const scan = byId("scan");
const filter = byId("filter");
const detail = byId("detail");
let tasks = [];

function element(tag, value, className) {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  return node;
}

function button(label, action, className) {
  const node = element("button", label, className);
  node.addEventListener("click", action);
  return node;
}

function openDetail(title, paragraphs) {
  byId("detail-title").textContent = title;
  byId("detail-content").replaceChildren(...paragraphs.map((text) => element("p", text)));
  detail.showModal();
}

function showSource(task) {
  openDetail(task.mail.subject, [task.mail.sender, task.mail.body]);
}

function showDraft(task) {
  const dependency = tasks.find((item) => item.id === task.depends_on);
  const notes = [task.draft];
  if (dependency) notes.push("Việc cần hoàn tất trước khi sử dụng bản nháp — " + dependency.title + ".");
  openDetail("Bản nháp · " + agents[task.agent], notes);
}

function renderTasks() {
  const visible = tasks.filter((task) => !filter.value || task.agent === filter.value);
  const cards = visible.map((task) => {
    const card = element("article", "", "card");
    const actions = element("div", "", "actions");
    actions.append(button("Xem thư nguồn", () => showSource(task)),
      button("Chạy Agent mẫu", () => showDraft(task), "primary"));
    const priority = element("span", task.priority, task.priority === "P1" ? "urgent" : "");
    const meta = element("p", "", "meta");
    meta.append(priority, " · " + agents[task.agent] + " · " + (task.due ?? "Chưa nêu hạn"));
    card.append(meta, element("h3", task.title), element("p", task.next), actions);
    return card;
  });
  byId("tasks").replaceChildren(...cards);
}

filter.replaceChildren(new Option("Tất cả", ""), ...Object.entries(agents).map(
  ([id, label]) => new Option(label, id)));
filter.addEventListener("change", renderTasks);
scan.addEventListener("click", async () => {
  scan.disabled = true;
  byId("status").textContent = "Đang tải thư mẫu…";
  try {
    const response = await fetch("./samples.json");
    if (!response.ok) throw new Error("Sample file unavailable");
    const mails = await response.json();
    tasks = mails.flatMap((mail) => mail.tasks.map((task) => ({ ...task, mail })));
    tasks.sort((a, b) => a.priority.localeCompare(b.priority, "vi"));
    const notices = mails.filter((mail) => mail.tasks.length === 0);
    byId("notice-list").replaceChildren(...notices.map((mail) => element("li", mail.subject)));
    byId("summary").textContent = tasks.length + " việc · " +
      tasks.filter((task) => task.priority === "P1").length + " ưu tiên cao";
    renderTasks();
    byId("workspace").hidden = false;
    byId("status").textContent = "Đã rà " + mails.length + " thư mẫu.";
  } catch {
    byId("status").textContent = "Không tải được thư mẫu. Hãy mở trang qua GitHub Pages hoặc máy chủ cục bộ.";
  } finally {
    scan.disabled = false;
  }
});
