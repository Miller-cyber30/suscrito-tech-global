import os
import tempfile
import shutil
import json
import urllib.request
import urllib.parse
from fastapi import FastAPI, Query, HTTPException, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse, FileResponse
import yt_dlp

app = FastAPI(title="SuscriTech Miniservidor Musica")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/buscar")
def buscar_musica(q: str = Query(..., min_length=1), limite: int = 10):
    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
        "skip_download": True,
        "extract_flat": True,
    }
    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(f"ytsearch{limite}:{q}", download=False)
            entries = info.get("entries") or []
            resultados = []
            for e in entries:
                if not e or not e.get("id"):
                    continue
                thumbs = e.get("thumbnails") or []
                thumb_url = thumbs[-1].get("url") if thumbs else e.get("thumbnail")
                resultados.append({
                    "id": e["id"],
                    "titulo": e.get("title") or "Sin titulo",
                    "canal": e.get("uploader") or e.get("channel") or "YouTube",
                    "duracion": e.get("duration"),
                    "thumbnail": thumb_url,
                })
            return {"resultados": resultados}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.get("/api/buscar-web")
def buscar_web(q: str = Query(..., min_length=1), limite: int = 8):
    resultados = []

    # 1) Búsqueda en SoundCloud vía yt-dlp (scsearch)
    try:
        ydl_opts = {
            "quiet": True,
            "no_warnings": True,
            "skip_download": True,
            "extract_flat": True,
        }
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(f"scsearch{limite}:{q}", download=False)
            for e in (info.get("entries") or []):
                if not e:
                    continue
                vid = e.get("id") or e.get("url")
                sc_url = e.get("url") or e.get("webpage_url")
                if not vid:
                    continue
                thumbs = e.get("thumbnails") or []
                thumb_url = thumbs[-1].get("url") if thumbs else e.get("thumbnail")
                resultados.append({
                    "id": f"sc_{vid}",
                    "titulo": e.get("title") or "Sin titulo",
                    "artista": e.get("uploader") or e.get("channel") or "SoundCloud",
                    "portada_url": thumb_url,
                    "audio_url": None,
                    "sc_url": sc_url,
                    "fuente": "SoundCloud",
                })
    except Exception:
        pass

    # 2) Búsqueda en catálogo abierto Jamendo (música con enlace directo de audio)
    try:
        params = urllib.parse.urlencode({
            "client_id": "56d30c95",
            "format": "json",
            "limit": limite,
            "search": q,
            "audioformat": "mp32",
        })
        url_jamendo = f"https://api.jamendo.com/v3.0/tracks/?{params}"
        req = urllib.request.Request(url_jamendo, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            for track in (data.get("results") or []):
                audio_link = track.get("audio") or track.get("audiodownload")
                if not audio_link:
                    continue
                resultados.append({
                    "id": f"jam_{track.get('id')}",
                    "titulo": track.get("name") or "Sin titulo",
                    "artista": track.get("artist_name") or "Jamendo",
                    "portada_url": track.get("image") or track.get("album_image"),
                    "audio_url": audio_link,
                    "sc_url": None,
                    "fuente": "Jamendo",
                })
    except Exception:
        pass

    return {"resultados": resultados}


@app.get("/api/stream-sc")
def stream_soundcloud(url: str = Query(..., min_length=1)):
    ydl_opts = {
        "format": "bestaudio/best",
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "skip_download": True,
    }
    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(url, download=False)
            audio_url = info.get("url")
            if not audio_url:
                raise HTTPException(status_code=404, detail="No se encontro flujo de audio en SoundCloud")

        req = urllib.request.Request(
            audio_url,
            headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
                "Referer": "https://soundcloud.com/",
            },
        )
        remote = urllib.request.urlopen(req, timeout=25)

        def iter_chunks():
            try:
                while True:
                    chunk = remote.read(64 * 1024)
                    if not chunk:
                        break
                    yield chunk
            finally:
                remote.close()

        return StreamingResponse(
            iter_chunks(),
            media_type="audio/mpeg",
            headers={"Accept-Ranges": "none", "Cache-Control": "no-cache"},
        )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.get("/api/stream")
def stream_audio(id: str = Query(..., min_length=1)):
    url_video = f"https://www.youtube.com/watch?v={id}"
    ydl_opts = {
        "format": "bestaudio[ext=m4a]/bestaudio/best",
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "extractor_args": {
            "youtube": {
                "player_client": ["android", "tv_embedded", "web"]
            }
        },
    }
    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(url_video, download=False)
            audio_url = info.get("url")
            if not audio_url:
                raise HTTPException(status_code=404, detail="No se encontro flujo de audio")

        headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            "Referer": "https://www.youtube.com/",
        }
        req = urllib.request.Request(audio_url, headers=headers)
        remote = urllib.request.urlopen(req, timeout=25)

        def iter_chunks():
            try:
                while True:
                    chunk = remote.read(64 * 1024)
                    if not chunk:
                        break
                    yield chunk
            finally:
                remote.close()

        return StreamingResponse(
            iter_chunks(),
            media_type="audio/mp4",
            headers={"Accept-Ranges": "none", "Cache-Control": "no-cache"},
        )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.get("/api/descargar-mp3")
def descargar_mp3(id: str = Query(..., min_length=1), background_tasks: BackgroundTasks = None):
    temp_dir = tempfile.mkdtemp(prefix="suscritech_mp3_")
    url_video = f"https://www.youtube.com/watch?v={id}"
    out_tmpl = os.path.join(temp_dir, "pista.%(ext)s")

    ydl_opts = {
        "format": "bestaudio/best",
        "outtmpl": out_tmpl,
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "extractor_args": {
            "youtube": {
                "player_client": ["android", "tv_embedded", "web"]
            }
        },
        "postprocessors": [
            {
                "key": "FFmpegExtractAudio",
                "preferredcodec": "mp3",
                "preferredquality": "128",
            }
        ],
    }

    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(url_video, download=True)
            titulo = (info.get("title") or "cancion").replace("/", "_").replace("\\", "_")

        mp3_path = os.path.join(temp_dir, "pista.mp3")
        if not os.path.exists(mp3_path):
            raise HTTPException(status_code=500, detail="No se genero el archivo MP3")

        if background_tasks is not None:
            background_tasks.add_task(shutil.rmtree, temp_dir, ignore_errors=True)

        return FileResponse(
            path=mp3_path,
            media_type="audio/mpeg",
            filename=f"{titulo}.mp3",
        )
    except HTTPException:
        shutil.rmtree(temp_dir, ignore_errors=True)
        raise
    except Exception as exc:
        shutil.rmtree(temp_dir, ignore_errors=True)
        raise HTTPException(status_code=500, detail=str(exc))
