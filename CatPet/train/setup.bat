@echo off
setlocal
pushd "%~dp0" || exit /b 1
if not exist ".venv\Scripts\python.exe" (
  python -m venv .venv || goto failed
)
".venv\Scripts\python.exe" -m pip install --upgrade pip || goto failed
".venv\Scripts\python.exe" -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cu126 || goto failed
".venv\Scripts\python.exe" -m pip install -r requirements.txt || goto failed
popd
exit /b 0

:failed
echo CatPet training setup failed.
popd
exit /b 1
