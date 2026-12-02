"use strict";

document.addEventListener("DOMContentLoaded", () => {
	document.querySelectorAll("[data-assistant-widget]").forEach((widget) => {
		const endpoint = widget.dataset.endpoint || "/api/chat";
		const toggle = widget.querySelector("[data-chat-toggle]");
		const panel = widget.querySelector("[data-chat-panel]");
		const close = widget.querySelector("[data-chat-close]");
		const form = widget.querySelector("[data-chat-form]");
		const input = widget.querySelector("[data-chat-input]");
		const messages = widget.querySelector("[data-chat-messages]");
		const submit = widget.querySelector("[data-chat-submit]");
		const history = [];
		let busy = false;
		const assistantName = widget.dataset.assistantName;

		if (!toggle || !panel || !form || !input || !messages || !submit) {
			console.error("El componente de asistente no contiene todos los elementos requeridos.");
			return;
		}
		if (assistantName) {
			const title = widget.querySelector("[data-assistant-title]");
			if (title) title.textContent = assistantName;
			panel.setAttribute("aria-label", assistantName);
		}

		const addMessage = (role, text, state) => {
			const item = document.createElement("div");
			item.className = `assistant-message assistant-message-${role}`;
			if (state) item.dataset.state = state;
			item.textContent = text;
			messages.appendChild(item);
			messages.scrollTop = messages.scrollHeight;
			return item;
		};

		const setOpen = (open) => {
			panel.hidden = !open;
			toggle.setAttribute("aria-expanded", String(open));
			if (open) input.focus();
		};

		const welcome = widget.dataset.welcome;
		if (welcome) addMessage("model", welcome, "welcome");

		toggle.addEventListener("click", () => setOpen(panel.hidden));
		if (close) close.addEventListener("click", () => setOpen(false));

		form.addEventListener("submit", async (event) => {
			event.preventDefault();
			const message = input.value.trim();
			if (!message || busy) return;

			addMessage("user", message);
			input.value = "";
			busy = true;
			submit.disabled = true;
			const loading = addMessage("model", "Escribiendo…", "loading");

			try {
				const response = await fetch(endpoint, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					credentials: "same-origin",
					body: JSON.stringify({ message, history: history.slice() }),
				});
				const data = await response.json();
				if (!response.ok) {
					throw new Error(data.error || `Error ${response.status}`);
				}
				if (typeof data.reply !== "string") {
					throw new Error("El servidor devolvió una respuesta inválida.");
				}

				loading.remove();
				addMessage("model", data.reply);
				history.push({ role: "user", parts: [{ text: message }] });
				history.push({ role: "model", parts: [{ text: data.reply }] });
			} catch (error) {
				loading.remove();
				addMessage("error", error.message || "No se pudo contactar al asistente.", "error");
			} finally {
				busy = false;
				submit.disabled = false;
				input.focus();
			}
		});
	});
});
