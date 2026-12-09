@echo off
chcp 65001 >nul
title 天命 Dev 启动
REM dev mode：直接读本地 web 源码，改源码后窗口里按 Ctrl+R 立即生效
REM 不影响已安装的 .exe，两者可并存运行
REM 清掉可能被其它 Electron 工具/终端注入的变量，否则 Electron 会以纯 Node 模式启动并闪退
set "ELECTRON_RUN_AS_NODE="
set "NODE_OPTIONS="
cd /d "%~dp0"
echo [dev-start] webRoot = %CD%\web
echo [dev-start] 改源码后窗口里按 Ctrl+R reload
echo [dev-start] 正在启动 Electron...
echo.
set "TM_ELECTRON=%CD%\node_modules\electron\dist\electron.exe"
if not exist "%TM_ELECTRON%" goto NO_ELECTRON
"%TM_ELECTRON%" . %*
set "TM_EXIT=%ERRORLEVEL%"
echo.
echo [dev-start] Electron 已退出，退出码=%TM_EXIT%
pause
exit /b %TM_EXIT%
:NO_ELECTRON
echo [dev-start] 错误：找不到 %TM_ELECTRON%
echo [dev-start] 请先在项目根目录执行 npm install
echo.
pause
exit /b 1
