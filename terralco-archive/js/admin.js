/**
 * Terralco Archive — admin/collaborator panel script.
 *
 * This talks to /api/login, /api/upload-signature, and /api/save-album.
 * Those paths work as-is on Vercel (real serverless routes under /api)
 * and on Netlify too, via the redirect rule in netlify.toml that maps
 * /api/* to /.netlify/functions/*.
 */

(function () {
  "use strict";

  const SESSION_KEY = "terralco_session";

  const els = {
    loginView: document.getElementById("loginView"),
    dashboardView: document.getElementById("dashboardView"),
    loginForm: document.getElementById("loginForm"),
    loginError: document.getElementById("loginError"),
    whoami: document.getElementById("whoami"),
    logoutBtn: document.getElementById("logoutBtn"),

    createAlbumForm: document.getElementById("createAlbumForm"),
    createAlbumStatus: document.getElementById("createAlbumStatus"),

    uploadForm: document.getElementById("uploadForm"),
    albumSelect: document.getElementById("albumSelect"),
    fileInput: document.getElementById("fileInput"),
    uploadBtn: document.getElementById("uploadBtn"),
    uploadProgress: document.getElementById("uploadProgress"),
    uploadStatus: document.getElementById("uploadStatus"),

    manageList: document.getElementById("manageList"),
  };

  let session = loadSession();

  init();

  function init() {
    els.loginForm.addEventListener("submit", onLogin);
    els.logoutBtn.addEventListener("click", onLogout);
    els.createAlbumForm.addEventListener("submit", onCreateAlbum);
    els.uploadForm.addEventListener("submit", onUpload);

    if (session) {
      showDashboard();
    } else {
      showLogin();
    }
  }

  function loadSession() {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function saveSession(data) {
    session = data;
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(data));
  }

  function clearSession() {
    session = null;
    sessionStorage.removeItem(SESSION_KEY);
  }

  function showLogin() {
    els.loginView.hidden = false;
    els.dashboardView.hidden = true;
  }

  function showDashboard() {
    els.loginView.hidden = true;
    els.dashboardView.hidden = false;
    els.whoami.textContent = session.name;
    refreshAlbums();
  }

  async function onLogin(e) {
    e.preventDefault();
    hide(els.loginError);
    const fd = new FormData(els.loginForm);
    const name = fd.get("name").trim();
    const password = fd.get("password");

    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Sign in failed.");
      saveSession({ token: data.token, name: data.name });
      els.loginForm.reset();
      showDashboard();
    } catch (err) {
      showText(els.loginError, err.message);
    }
  }

  function onLogout() {
    clearSession();
    showLogin();
  }

  async function authedFetch(url, options = {}) {
    const res = await fetch(url, {
      ...options,
      headers: {
        ...(options.headers || {}),
        Authorization: `Bearer ${session.token}`,
      },
    });
    if (res.status === 401) {
      clearSession();
      showLogin();
      throw new Error("Your session expired. Please sign in again.");
    }
    return res;
  }

  async function onCreateAlbum(e) {
    e.preventDefault();
    hide(els.createAlbumStatus);
    const fd = new FormData(els.createAlbumForm);
    const payload = {
      title: fd.get("title").trim(),
      date: fd.get("date") || undefined,
      location: fd.get("location").trim(),
      description: fd.get("description").trim(),
    };

    const btn = els.createAlbumForm.querySelector("button[type=submit]");
    btn.disabled = true;
    try {
      const res = await authedFetch("/api/save-album", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "createAlbum", payload }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not create album.");
      showText(els.createAlbumStatus, `Album "${payload.title}" created.`, false);
      els.createAlbumForm.reset();
      await refreshAlbums(data.albumId);
    } catch (err) {
      showText(els.createAlbumStatus, err.message, true);
    } finally {
      btn.disabled = false;
    }
  }

  async function fetchAlbumsData() {
    const res = await fetch("data/albums.json", { cache: "no-store" });
    if (!res.ok) throw new Error("Could not load albums.json");
    return res.json();
  }

  async function refreshAlbums(selectId) {
    let data;
    try {
      data = await fetchAlbumsData();
    } catch (err) {
      els.manageList.innerHTML = `<p class="form-status is-error">${escapeHtml(err.message)}</p>`;
      return;
    }

    const albums = Array.isArray(data.albums) ? data.albums : [];

    // populate the upload form's album picker
    els.albumSelect.innerHTML =
      albums.length === 0
        ? `<option value="">No albums yet — create one first</option>`
        : albums
            .map((a) => `<option value="${escapeAttr(a.id)}">${escapeHtml(a.title)}</option>`)
            .join("");
    if (selectId) els.albumSelect.value = selectId;

    // populate the management list
    if (albums.length === 0) {
      els.manageList.innerHTML = `<p class="admin-sub">No albums yet.</p>`;
      return;
    }

    els.manageList.innerHTML = "";
    for (const album of albums) {
      els.manageList.appendChild(buildManageRow(album));
    }
  }

  function buildManageRow(album) {
    const wrap = document.createElement("div");
    wrap.className = "manage-album";

    const photos = Array.isArray(album.photos) ? album.photos : [];

    wrap.innerHTML = `
      <div class="manage-album-head">
        <div>
          <div class="manage-album-title">${escapeHtml(album.title)}</div>
          <div class="manage-album-meta">${photos.length} photo${photos.length === 1 ? "" : "s"}${album.date ? " · " + escapeHtml(album.date) : ""}</div>
        </div>
        <button type="button" class="ghost-btn" data-delete-album="${escapeAttr(album.id)}">Delete album</button>
      </div>
      <div class="manage-photo-grid"></div>
    `;

    const grid = wrap.querySelector(".manage-photo-grid");
    for (const photo of photos) {
      const isCover = (album.cover || (photos[0] && photos[0].url)) === photo.url;
      const cell = document.createElement("div");
      cell.className = "manage-photo" + (isCover ? " is-cover" : "");
      cell.innerHTML = `
        <img src="${escapeAttr(photo.url)}" alt="">
        <button type="button" class="photo-delete" title="Delete photo">&times;</button>
        ${
          isCover
            ? `<span class="cover-badge">Cover</span>`
            : `<button type="button" class="photo-cover" title="Use this photo as the album cover">Set cover</button>`
        }
      `;
      cell.querySelector(".photo-delete").addEventListener("click", () => deletePhoto(album.id, photo.url));
      const coverBtn = cell.querySelector(".photo-cover");
      if (coverBtn) coverBtn.addEventListener("click", () => setCover(album.id, photo.url));
      grid.appendChild(cell);
    }

    wrap.querySelector("[data-delete-album]").addEventListener("click", () => deleteAlbum(album.id, album.title));

    return wrap;
  }

  async function deleteAlbum(albumId, title) {
    if (!confirm(`Delete the album "${title}" and all its photos from the archive? This can't be undone here.`)) return;
    try {
      const res = await authedFetch("/api/save-album", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "deleteAlbum", payload: { albumId } }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not delete album.");
      await refreshAlbums();
    } catch (err) {
      alert(err.message);
    }
  }

  async function deletePhoto(albumId, photoUrl) {
    if (!confirm("Remove this photo from the album?")) return;
    try {
      const res = await authedFetch("/api/save-album", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "deletePhoto", payload: { albumId, photoUrl } }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not delete photo.");
      await refreshAlbums();
    } catch (err) {
      alert(err.message);
    }
  }

  async function setCover(albumId, photoUrl) {
    try {
      const res = await authedFetch("/api/save-album", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "setCover", payload: { albumId, photoUrl } }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not set the cover.");
      alert("Cover saved. It will show on the site (and here) after the redeploy finishes, usually under a minute.");
      await refreshAlbums();
    } catch (err) {
      alert(err.message);
    }
  }

  async function onUpload(e) {
    e.preventDefault();
    hide(els.uploadStatus);
    const albumId = els.albumSelect.value;
    const files = Array.from(els.fileInput.files || []);
    if (!albumId) return showText(els.uploadStatus, "Choose an album first.", true);
    if (files.length === 0) return showText(els.uploadStatus, "Choose at least one photo.", true);

    els.uploadBtn.disabled = true;
    els.uploadProgress.hidden = false;
    els.uploadProgress.innerHTML = "";

    try {
      // 1. Get a signed Cloudinary upload signature scoped to this album.
      const sigRes = await authedFetch("/api/upload-signature", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ albumId }),
      });
      const sig = await sigRes.json();
      if (!sigRes.ok) throw new Error(sig.error || "Could not authorize upload.");

      // 2. Upload each file straight to Cloudinary using that signature.
      const uploaded = [];
      for (const file of files) {
        const line = document.createElement("div");
        line.textContent = `Uploading ${file.name}…`;
        els.uploadProgress.appendChild(line);

        let prepared = file;
        if (file.size > MAX_UPLOAD_BYTES) {
          line.textContent = `Shrinking ${file.name} (over 10 MB)…`;
          prepared = await shrinkIfNeeded(file);
        }
        line.textContent = `Uploading ${file.name}…`;
        const url = await uploadToCloudinary(prepared, sig);
        uploaded.push({ url, caption: "" });
        line.textContent = `Uploaded ${file.name}`;
      }

      // 3. Save the new photo URLs into albums.json.
      const saveRes = await authedFetch("/api/save-album", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "addPhotos", payload: { albumId, photos: uploaded } }),
      });
      const saveData = await saveRes.json();
      if (!saveRes.ok) throw new Error(saveData.error || "Upload succeeded but saving to the album failed.");

      showText(els.uploadStatus, `Added ${uploaded.length} photo(s). They'll appear once the site redeploys (usually under a minute).`, false);
      els.uploadForm.reset();
      await refreshAlbums(albumId);
    } catch (err) {
      showText(els.uploadStatus, err.message, true);
    } finally {
      els.uploadBtn.disabled = false;
    }
  }

  // Cloudinary's free plan rejects images over 10 MB, so anything bigger is
  // re-encoded as a JPEG (and scaled down if needed) until it fits.
  const MAX_UPLOAD_BYTES = 9.5 * 1024 * 1024;

  async function shrinkIfNeeded(file) {
    if (file.size <= MAX_UPLOAD_BYTES || !file.type.startsWith("image/")) return file;

    const bitmap = await createImageBitmap(file);
    let scale = Math.min(1, 4000 / Math.max(bitmap.width, bitmap.height));
    let quality = 0.92;

    for (let attempt = 0; attempt < 8; attempt++) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      if (blob && blob.size <= MAX_UPLOAD_BYTES) {
        bitmap.close();
        const newName = file.name.replace(/\.[^.]+$/, "") + ".jpg";
        return new File([blob], newName, { type: "image/jpeg" });
      }
      quality = Math.max(0.6, quality - 0.08);
      scale *= 0.85;
    }

    bitmap.close();
    throw new Error(`"${file.name}" is still over 10 MB after shrinking. Try exporting a smaller version.`);
  }

  function uploadToCloudinary(file, sig) {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("api_key", sig.apiKey);
    formData.append("timestamp", sig.timestamp);
    formData.append("signature", sig.signature);
    formData.append("folder", sig.folder);

    return fetch(`https://api.cloudinary.com/v1_1/${sig.cloudName}/auto/upload`, {
      method: "POST",
      body: formData,
    })
      .then((res) => res.json())
      .then((data) => {
        if (!data.secure_url) throw new Error(data.error?.message || "Cloudinary upload failed.");
        return data.secure_url;
      });
  }

  function showText(el, text, isError) {
    el.textContent = text;
    el.hidden = false;
    el.classList.toggle("is-error", !!isError);
  }
  function hide(el) {
    el.hidden = true;
  }
  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }
  function escapeAttr(str) {
    return escapeHtml(str);
  }
})();
