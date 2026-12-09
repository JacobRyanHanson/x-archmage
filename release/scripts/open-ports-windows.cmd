@echo off
rem Archmage: let friends on other computers reach the server you host.
rem
rem Adds one inbound Windows Defender Firewall rule, "Archmage server", that allows TCP on three ports:
rem   17171  the port friends connect to
rem   17179  the server's callback port (each player's client also opens a connection here)
rem   17172  the first port + 1: players' own avatar pictures, shared between Archmage players
rem This is what Archmage's "Host a server" does when you accept its Windows prompt. Use it if you declined
rem that prompt or Archmage couldn't change the firewall. Other ports: open-ports-windows.cmd 17271 17279
rem To undo: netsh advfirewall firewall delete rule name="Archmage server"   (as administrator)
rem
rem Your router must forward the same three ports (TCP) to this computer too; Archmage does that through UPnP when
rem the router allows it. See docs/hosting.md.

setlocal
set "PORT=%~1"
set "SECONDARY=%~2"
if "%PORT%"=="" set "PORT=17171"
if "%SECONDARY%"=="" set "SECONDARY=17179"
set /a PICTURES=%PORT%+1

rem not elevated yet: ask Windows (UAC) to run this script again as administrator, with the same ports
net session >nul 2>&1
if errorlevel 1 (
    echo Asking Windows for permission to change the firewall...
    powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '%~f0' -ArgumentList '%PORT% %SECONDARY%' -Verb RunAs"
    exit /b
)

echo Allowing TCP ports %PORT%, %SECONDARY% and %PICTURES% in through Windows Defender Firewall...
netsh advfirewall firewall delete rule name="Archmage server" >nul 2>&1
netsh advfirewall firewall add rule name="Archmage server" dir=in action=allow protocol=TCP localport=%PORT%,%SECONDARY%,%PICTURES% profile=any description="Archmage: friends joining the server you host"
if errorlevel 1 (
    echo Couldn't add the rule.
) else (
    echo Done. Friends can now reach ports %PORT%, %SECONDARY% and %PICTURES% on this computer.
)
pause
