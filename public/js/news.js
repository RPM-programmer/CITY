document.addEventListener("DOMContentLoaded", () => {
  const textArea = document.getElementById("news-text");
  const insertLinkBtn = document.getElementById("insert-link-btn");
  const insertBoldBtn = document.getElementById("insert-bold-btn");

  // Список объектов: { id, file, previewUrl, status: 'pending'|'uploading'|'uploaded'|'error', uploadedUrl }
  let photoItems = [];

  // Сжатие изображения перед отправкой на сервер
  function compressImage(file, maxWidth = 1280, quality = 0.8) {
    return new Promise((resolve) => {
      if (file.size < 300 * 1024) {
        return resolve(file);
      }

      const img = new Image();
      const reader = new FileReader();

      reader.onload = (e) => {
        img.src = e.target.result;
      };

      img.onload = () => {
        const canvas = document.createElement("canvas");
        let width = img.width;
        let height = img.height;

        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }

        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);

        canvas.toBlob(
          (blob) => {
            if (!blob) return resolve(file);
            const compressedFile = new File(
              [blob],
              file.name.replace(/\.[^.]+$/, ".jpg"),
              { type: "image/jpeg" },
            );
            resolve(compressedFile);
          },
          "image/jpeg",
          quality,
        );
      };

      img.onerror = () => resolve(file);
      reader.readAsDataURL(file);
    });
  }

  // Проверка и безопасный перевод расширенного Markdown в HTML
  function convertMarkdownToSafeHtml(markdownText) {
    const dangerousPatterns = [
      /<script\b[^>]*>/i,
      /javascript\s*:/i,
      /data\s*:text\/html/i,
      /on\w+\s*=/i,
      /<iframe\b[^>]*>/i,
      /<object\b[^>]*>/i,
      /<embed\b[^>]*>/i,
      /<style\b[^>]*>/i,
    ];

    for (const pattern of dangerousPatterns) {
      if (pattern.test(markdownText)) {
        throw new Error("Обнаружен запрещённый или небезопасный HTML/JS код.");
      }
    }

    const rawHtml =
      typeof window.marked !== "undefined"
        ? window.marked.parse(markdownText, { breaks: true, gfm: true })
        : markdownText.replace(/\n/g, "<br>");

    const cleanHtml =
      typeof window.DOMPurify !== "undefined"
        ? window.DOMPurify.sanitize(rawHtml, {
            ALLOWED_TAGS: [
              "p",
              "br",
              "hr",
              "strong",
              "b",
              "em",
              "i",
              "u",
              "s",
              "del",
              "mark",
              "sub",
              "sup",
              "a",
              "img",
              "ul",
              "ol",
              "li",
              "input",
              "h1",
              "h2",
              "h3",
              "h4",
              "h5",
              "h6",
              "blockquote",
              "code",
              "pre",
              "table",
              "thead",
              "tbody",
              "tr",
              "th",
              "td",
              "details",
              "summary",
            ],
            ALLOWED_ATTR: [
              "href",
              "title",
              "target",
              "rel",
              "src",
              "alt",
              "type",
              "checked",
              "disabled",
              "align",
              "open",
            ],
          })
        : rawHtml;

    const tempDiv = document.createElement("div");
    tempDiv.innerHTML = cleanHtml;

    tempDiv.querySelectorAll("a").forEach((link) => {
      const href = link.getAttribute("href") || "";
      if (!/^(https?:\/\/|mailto:|\/)/i.test(href)) {
        link.removeAttribute("href");
      } else {
        link.setAttribute("target", "_blank");
        link.setAttribute("rel", "noopener noreferrer");
      }
    });

    tempDiv.querySelectorAll("img").forEach((img) => {
      const src = img.getAttribute("src") || "";
      if (!/^https?:\/\//i.test(src)) {
        img.remove();
      } else {
        img.setAttribute("loading", "lazy");
      }
    });

    tempDiv.querySelectorAll("input").forEach((inp) => {
      if (inp.getAttribute("type") !== "checkbox") {
        inp.remove();
      } else {
        inp.setAttribute("disabled", "true");
      }
    });

    return tempDiv.innerHTML.trim();
  }

  // Кнопка вставки Markdown-ссылки
  if (insertLinkBtn && textArea) {
    insertLinkBtn.addEventListener("click", () => {
      const url = prompt("Введите URL ссылки (https://...):", "https://");
      if (!url || url.trim() === "" || url.trim() === "https://") return;

      const title =
        prompt("Введите текст ссылки (необязательно):", "") || url.trim();
      const mdLink = `[${title.trim()}](${url.trim()})`;

      const needsSpace =
        textArea.value.length > 0 && !/\s$/.test(textArea.value);
      textArea.value += (needsSpace ? " " : "") + mdLink + " ";
      textArea.focus();
    });
  }

  // Кнопка вставки жирного текста
  if (insertBoldBtn && textArea) {
    insertBoldBtn.addEventListener("click", () => {
      const start = textArea.selectionStart;
      const end = textArea.selectionEnd;
      const selected = textArea.value.substring(start, end) || "жирный текст";
      const replacement = `**${selected}**`;

      textArea.setRangeText(replacement, start, end, "select");
      textArea.focus();
    });
  }

  // Загрузка одного конкретного фото по нажатию на кнопку в углу миниатюры
  async function uploadSinglePhoto(item) {
    if (item.status === "uploading" || item.status === "uploaded") return;

    item.status = "uploading";
    renderImagePreviews();

    try {
      const singleData = new FormData();
      singleData.append("image", item.file);

      const response = await fetch("/news/upload", {
        method: "POST",
        body: singleData,
      });

      if (!response.ok) {
        throw new Error(`Ошибка ${response.status}`);
      }

      const result = await response.json();
      item.uploadedUrl = result.url;
      item.status = "uploaded";
    } catch (err) {
      console.error("Ошибка загрузки фото:", err);
      item.status = "error";
    }

    renderImagePreviews();
  }

  // Отрисовка сетки миниатюр
  const imageInput = document.getElementById("news-image");
  const previewBox = document.getElementById("image-preview-box");
  const previewGrid = document.getElementById("preview-grid");
  const removeImgBtn = document.getElementById("remove-img-btn");

  function renderImagePreviews() {
    if (!previewBox || !previewGrid) return;
    previewGrid.innerHTML = "";

    if (photoItems.length === 0) {
      previewBox.style.display = "none";
      return;
    }

    previewBox.style.display = "flex";

    photoItems.forEach((item, index) => {
      const itemWrapper = document.createElement("div");
      itemWrapper.className = `preview-item status-${item.status}`;

      const img = document.createElement("img");
      img.src = item.previewUrl;
      img.alt = item.file.name;

      // Кнопка "Загрузить" в левом верхнем углу миниатюры
      const uploadBtn = document.createElement("button");
      uploadBtn.type = "button";
      uploadBtn.className = "upload-single-btn";

      if (item.status === "pending") {
        uploadBtn.textContent = "↑ Загрузить";
        uploadBtn.title = "Загрузить это фото на сервер";
        uploadBtn.addEventListener("click", () => uploadSinglePhoto(item));
      } else if (item.status === "uploading") {
        uploadBtn.textContent = "⏳...";
        uploadBtn.disabled = true;
      } else if (item.status === "uploaded") {
        uploadBtn.textContent = "✓ Готово";
        uploadBtn.classList.add("uploaded");
        uploadBtn.disabled = true;
      } else if (item.status === "error") {
        uploadBtn.textContent = "↻ Повтор";
        uploadBtn.classList.add("error");
        uploadBtn.title = "Ошибка загрузки, нажмите чтобы повторить";
        uploadBtn.addEventListener("click", () => uploadSinglePhoto(item));
      }

      // Кнопка удаления в правом верхнем углу
      const delSingleBtn = document.createElement("button");
      delSingleBtn.type = "button";
      delSingleBtn.className = "remove-single-btn";
      delSingleBtn.textContent = "×";
      delSingleBtn.title = "Удалить это фото";
      delSingleBtn.addEventListener("click", () => {
        photoItems.splice(index, 1);
        renderImagePreviews();
      });

      itemWrapper.appendChild(img);
      itemWrapper.appendChild(uploadBtn);
      itemWrapper.appendChild(delSingleBtn);
      previewGrid.appendChild(itemWrapper);
    });
  }

  // Добавление одного выбранного фото в список
  if (imageInput) {
    imageInput.addEventListener("change", async () => {
      const file = imageInput.files[0];
      if (file) {
        if (photoItems.length >= 10) {
          alert("Максимум 10 изображений к одной новости.");
          imageInput.value = "";
          return;
        }

        const compressed = await compressImage(file);
        const reader = new FileReader();
        reader.onload = (e) => {
          photoItems.push({
            id: Date.now() + Math.random(),
            file: compressed,
            previewUrl: e.target.result,
            status: "pending",
            uploadedUrl: null,
          });
          renderImagePreviews();
        };
        reader.readAsDataURL(compressed);
      }
      imageInput.value = "";
    });
  }

  if (removeImgBtn) {
    removeImgBtn.addEventListener("click", () => {
      photoItems = [];
      if (imageInput) imageInput.value = "";
      renderImagePreviews();
    });
  }

  // Отправка формы новости (отправляет только уже загруженные фото)
  const forms = document.querySelectorAll(".card-form");

  forms.forEach((form) => {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();

      const submitBtn = form.querySelector('[type="submit"]');
      const statusBox = form.querySelector(".form-status");
      const originalBtnText = submitBtn.value || submitBtn.textContent;

      const formData = new FormData(form);
      const isNewsForm = form.querySelector("#news-image") !== null;

      if (statusBox) {
        statusBox.textContent = "";
        statusBox.className = "form-status";
      }
      // Проверяем, не осталось ли незагруженных фото
      if (isNewsForm) {
        const hasPending = photoItems.some(
          (item) => item.status !== "uploaded",
        );
        if (hasPending) {
          if (statusBox) {
            statusBox.textContent =
              "Нажмите «↑ Загрузить» на каждом выбранном фото (или удалите лишние) перед публикацией.";
            statusBox.classList.add("error");
          }
          return;
        }
      }
      submitBtn.disabled = true;
      submitBtn.value = "Публикация...";
      try {
        const payload = Object.fromEntries(formData.entries());
        if (payload.text) {
          payload.text = convertMarkdownToSafeHtml(payload.text);
        }
        if (isNewsForm) {
          payload.images = photoItems.map((item) => item.uploadedUrl);
        }
        const response = await fetch(form.action, {
          method: form.method || "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        });
        if (!response.ok) {
          throw new Error(`Ошибка сервера: ${response.status}`);
        }
        form.reset();
        photoItems = [];
        renderImagePreviews();
        if (statusBox) {
          statusBox.textContent = "Успешно опубликовано!";
          statusBox.classList.add("success");
        }
      } catch (error) {
        console.error("Ошибка отправки:", error);
        if (statusBox) {
          statusBox.textContent =
            error.message || "Не удалось отправить данные. Попробуйте ещё раз.";
          statusBox.classList.add("error");
        }
      } finally {
        submitBtn.disabled = false;
        submitBtn.value = originalBtnText;
      }
    });
  });
});
