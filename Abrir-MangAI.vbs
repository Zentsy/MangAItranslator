Option Explicit

Dim fso, shell, scriptDir, logFile, cmd, exitCode, logStream, logText
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
logFile = shell.ExpandEnvironmentStrings("%TEMP%") & "\mangai-dev.log"

' Se o MangAI Translator ja estiver aberto, traz a janela para frente
If shell.AppActivate("MangAI Translator") Then
    WScript.Quit 0
End If

' Garante que Cargo e Node estejam no PATH e registra log em %TEMP%\mangai-dev.log
Dim installStep
If Not fso.FolderExists(scriptDir & "\node_modules") Then
    installStep = "npm ci && "
Else
    installStep = ""
End If

cmd = "cmd.exe /c ""cd /d " & Chr(34) & scriptDir & Chr(34) & _
      " && set PATH=%USERPROFILE%\.cargo\bin;%PATH%" & _
      " && " & installStep & "npx tauri dev > " & Chr(34) & logFile & Chr(34) & " 2>&1"""

' Executa minimizado (7) e aguarda encerrar (True) para evitar cliques duplicados e capturar erros
exitCode = shell.Run(cmd, 7, True)

If exitCode <> 0 Then
    logText = ""
    If fso.FileExists(logFile) Then
        Set logStream = fso.OpenTextFile(logFile, 1)
        If Not logStream.AtEndOfStream Then
            logText = Right(logStream.ReadAll, 900)
        End If
        logStream.Close
    End If
    MsgBox "Nao foi possivel iniciar o MangAI Translator (codigo " & exitCode & ")." & vbCrLf & vbCrLf & _
           "Log completo: " & logFile & vbCrLf & vbCrLf & logText, vbExclamation, "MangAI Translator"
End If

Set shell = Nothing
Set fso = Nothing
