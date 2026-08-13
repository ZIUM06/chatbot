(function () {
    const fallbackMessage = "Sorry, I'm having trouble connecting right now. Please try again in a moment.";
    const endpoint = "/api/chat";
    const assetVersion = "20260813-openrouter";
    const shmiaImage = `assets/shmia-chatbot.png?v=${assetVersion}`;
    const conversationHistory = [];

    function createTypingIndicator() {
        const indicator = document.createElement("div");
        indicator.className = "typing-indicator";
        indicator.setAttribute("aria-label", "AI is typing");
        indicator.innerHTML = "<span></span><span></span><span></span>";
        return indicator;
    }

    function scrollToLatest(messagesEl) {
        requestAnimationFrame(() => {
            messagesEl.scrollTop = messagesEl.scrollHeight;
        });
    }

    function setRobotState(panel, state) {
        panel.dataset.state = state;
    }

    function appendUserMessage(messagesEl, text) {
        const message = document.createElement("div");
        message.className = "user-message";
        message.textContent = text;
        messagesEl.appendChild(message);
        scrollToLatest(messagesEl);
    }

    function appendAiContainer(messagesEl) {
        const aiMessage = document.createElement("div");
        aiMessage.className = "ai-message";

        const avatar = document.createElement("div");
        avatar.className = "ai-avatar";
        const avatarImage = document.createElement("img");
        avatarImage.src = shmiaImage;
        avatarImage.alt = "shmia";
        avatar.appendChild(avatarImage);

        const response = document.createElement("div");
        response.className = "ai-response";
        response.appendChild(createTypingIndicator());

        aiMessage.appendChild(avatar);
        aiMessage.appendChild(response);
        messagesEl.appendChild(aiMessage);
        scrollToLatest(messagesEl);

        return response;
    }

    function typeResponse(target, text, messagesEl) {
        return new Promise((resolve) => {
            target.textContent = "";
            const cleanText = text && text.trim() ? text.trim() : fallbackMessage;
            let index = 0;
            const speed = cleanText.length > 420 ? 8 : 14;

            function tick() {
                target.textContent = cleanText.slice(0, index);
                scrollToLatest(messagesEl);

                if (index >= cleanText.length) {
                    resolve();
                    return;
                }

                index += 1;
                window.setTimeout(tick, speed);
            }

            tick();
        });
    }

    async function askBackend(message) {
        const response = await fetch(endpoint, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                message,
                history: conversationHistory.slice(-12)
            })
        });

        if (!response.ok) {
            throw new Error("Chat request failed");
        }

        const data = await response.json();
        return data.reply || fallbackMessage;
    }

    async function loadMarkup() {
        const existing = document.querySelector(".hotel-ai-chatbot");
        if (existing) {
            return existing;
        }

        try {
            const response = await fetch(`chatbot.html?v=${assetVersion}`, { cache: "reload" });
            if (!response.ok) {
                throw new Error("Unable to load chatbot component");
            }

            const markup = await response.text();
            const mount = document.createElement("div");
            mount.innerHTML = markup.trim();
            const root = mount.firstElementChild;

            if (!root) {
                throw new Error("Chatbot component markup is empty");
            }

            document.body.appendChild(root);
            root.querySelectorAll('img[src="assets/shmia-chatbot.png"]').forEach((image) => {
                image.src = shmiaImage;
            });
            return root;
        } catch (error) {
            console.error("Chatbot markup load failed:", error);
            return null;
        }
    }

    async function initChatbot() {
        const root = await loadMarkup();
        if (!root) {
            return;
        }

        const panel = root.querySelector(".chatbot-panel");
        const launcher = root.querySelector(".chatbot-launcher");
        const closeButton = root.querySelector(".chatbot-close");
        const form = root.querySelector("#chatbotForm");
        const input = root.querySelector("#chatbotInput");
        const sendButton = root.querySelector(".chatbot-send");
        const messagesEl = root.querySelector("#chatbotMessages");

        if (!panel || !launcher || !closeButton || !form || !input || !sendButton || !messagesEl) {
            return;
        }

        closeButton.addEventListener("click", () => {
            panel.classList.add("is-minimized");
            launcher.classList.add("is-visible");
            launcher.setAttribute("aria-expanded", "false");
        });

        launcher.addEventListener("click", () => {
            panel.classList.remove("is-minimized");
            launcher.classList.remove("is-visible");
            launcher.setAttribute("aria-expanded", "true");
            input.focus();
            scrollToLatest(messagesEl);
        });

        form.addEventListener("submit", async (event) => {
            event.preventDefault();

            const message = input.value.trim();
            if (!message) {
                return;
            }

            input.value = "";
            input.disabled = true;
            sendButton.disabled = true;

            appendUserMessage(messagesEl, message);
            const responseEl = appendAiContainer(messagesEl);
            setRobotState(panel, "thinking");

            try {
                conversationHistory.push({ role: "user", content: message });
                const reply = await askBackend(message);

                setRobotState(panel, "typing");
                await typeResponse(responseEl, reply, messagesEl);
                conversationHistory.push({ role: "assistant", content: reply });
            } catch (error) {
                setRobotState(panel, "responding");
                await typeResponse(responseEl, fallbackMessage, messagesEl);
                conversationHistory.push({ role: "assistant", content: fallbackMessage });
            } finally {
                input.disabled = false;
                sendButton.disabled = false;
                input.focus();
                window.setTimeout(() => setRobotState(panel, "idle"), 450);
            }
        });
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => {
            initChatbot();
        });
    } else {
        initChatbot();
    }
})();
