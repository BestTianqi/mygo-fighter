"""Bundle a staged three-role Linux server update without relying on Windows file modes."""
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile
import tarfile

ROOT = Path(__file__).resolve().parents[1]
STAGE = ROOT / "backend/target/universal/stage"
OUT = ROOT / "output/bilibili-toy"
ARCHIVE = "MyGO-Fighter-TOY-server-update.tar.gz"


def add(tar, name, data, mode=0o644):
    entry = tarfile.TarInfo(name)
    entry.mode = mode
    entry.size = len(data)
    tar.addfile(entry, BytesIO(data))


def stage_server(target):
    launcher = STAGE / "bin/mygo-server"
    if not launcher.is_file() or not (STAGE / "web/index.html").is_file():
        raise ValueError("Run npm run build and npm run stage first")
    app, = (STAGE / "lib").glob("mygo.mygo-server-*.jar")
    with ZipFile(app) as jar:
        for name in ("services/edge/routes/ToyAccess.class", "simulation.js"):
            jar.getinfo(name)
    built = ROOT / "frontend/dist"
    files = {p.relative_to(built) for p in built.rglob("*") if p.is_file()}
    if files != {p.relative_to(STAGE / "web") for p in (STAGE / "web").rglob("*") if p.is_file()}:
        raise ValueError("Staged website is out of date")
    with tarfile.open(target, "w:gz", compresslevel=5) as tar:
        for file in sorted(STAGE.rglob("*")):
            if file.is_symlink():
                raise ValueError(f"Unexpected symlink {file}")
            if not file.is_file():
                continue
            path = file.relative_to(STAGE).as_posix()
            data = file.read_bytes()
            if path.startswith("web/") and (built / path[4:]).read_bytes() != data:
                raise ValueError(f"Stale staged asset {path}")
            if file == launcher:
                data = data.replace(b"\r\n", b"\n")
            add(tar, "mygo-server/" + path, data, 0o755 if file == launcher else 0o644)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=OUT) as directory:
        temp = Path(directory)
        server = temp / "release.tgz"
        stage_server(server)
        checks = []
        with tarfile.open(temp / ARCHIVE, "w:gz", compresslevel=1) as tar:
            for path in (server, ROOT / "deploy/activate.sh", ROOT / "deploy/rollback.sh",
                         ROOT / "docs/toy-online.md"):
                data = path.read_bytes()
                if path != server:
                    data = data.replace(b"\r\n", b"\n")
                checks.append(f"{sha256(data).hexdigest()}  {path.name}\n")
                add(tar, "mygo-toy/" + path.name, data, 0o755 if path.suffix == ".sh" else 0o644)
            add(tar, "mygo-toy/SHA256SUMS", "".join(checks).encode("ascii"))
        (temp / ARCHIVE).replace(OUT / ARCHIVE)
    print(ARCHIVE, (OUT / ARCHIVE).stat().st_size, "bytes")


if __name__ == "__main__":
    main()
