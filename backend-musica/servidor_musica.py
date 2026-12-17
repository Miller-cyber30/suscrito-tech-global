import os
import tempfile
import shutil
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


@app.get("/api/stream")
def stream_audio(id: str = Query(..., min_length=1)):
    url_video = f"https://www.youtube.com/watch?v={id}"
    ydl_opts = {
        "format": "bestaudio[ext=m4a]/bestaudio/best",
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
    }
    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(url_video, download=False)
            audio_url = info.get("url")
            if not audio_url:
                raise HTTPException(status_code=404, detail="No se encontro flujo de audio")

        import urllib.request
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
        "postprocessors": [
            {
                "key": "FFmpegExtractAudio",
                "preferredcodec": "mp3",
                "preferredquality": "192",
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
