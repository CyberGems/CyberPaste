; CyberPaste - NSIS installer hooks
;
; The Tauri NSIS template remembers the last install folder as the default
; value of ${MANUPRODUCTKEY} so a reinstall lands in the same place. It clears
; that value only when the uninstaller's "Delete app data" checkbox is ticked
; AND only under the uninstaller's own shell context (SHCTX), so a plain
; uninstall leaves it behind in both hives. A stale value then overrides the
; install-mode choice on every later run: picking "only for me" can still be
; forced to Program Files. Clear it in both hives here; the /ifempty pass drops
; the key only when nothing else remains in it. Updates are skipped, matching
; the template, so an update keeps the current folder.

!ifndef CYBERPASTE_INSTALLER_NSH
!define CYBERPASTE_INSTALLER_NSH

!include LogicLib.nsh
!include nsDialogs.nsh

; Test harnesses may predefine these keys to keep their registry writes
; isolated; the defaults are the real HKCU Run entry the app reads.
!ifndef CYBERPASTE_RUN_KEY
!define CYBERPASTE_RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"
!endif
!ifndef CYBERPASTE_RUN_VALUE
!define CYBERPASTE_RUN_VALUE "CyberPaste"
!endif

; The dialog title is a fixed literal, not a LangString: NSIS resolves
; `$(Name)` once when the installer starts and caches it, so a translated
; title would keep the launch language even after a choice in this dialog.
!define MUI_LANGDLL_WINDOWTITLE "CyberPaste"

LangString CYBERPASTE_LANGDLL_INFO 1033 "Select the installer language.$\r$\nIt applies to the installer only."
LangString CYBERPASTE_LANGDLL_INFO 1031 "Wählen Sie die Sprache des Installers.$\r$\nSie gilt nur für den Installer."
LangString CYBERPASTE_LANGDLL_INFO 1036 "Choisissez la langue de l'installateur.$\r$\nElle s'applique uniquement à l'installateur."
LangString CYBERPASTE_LANGDLL_INFO 1040 "Scegli la lingua del programma di installazione.$\r$\nVale solo per il programma di installazione."
LangString CYBERPASTE_LANGDLL_INFO 1046 "Selecione o idioma do instalador.$\r$\nAplica-se apenas ao instalador."
LangString CYBERPASTE_LANGDLL_INFO 1034 "Selecciona el idioma del instalador.$\r$\nSolo se aplica al instalador."
!define MUI_LANGDLL_INFO "$(CYBERPASTE_LANGDLL_INFO)"

LangString CYBERPASTE_STARTUP_TITLE 1033 "Startup options"
LangString CYBERPASTE_STARTUP_TITLE 1034 "Opciones de inicio"
LangString CYBERPASTE_STARTUP_TITLE 1031 "Startoptionen"
LangString CYBERPASTE_STARTUP_TITLE 1036 "Options de démarrage"
LangString CYBERPASTE_STARTUP_TITLE 1040 "Opzioni di avvio"
LangString CYBERPASTE_STARTUP_TITLE 1046 "Opções de inicialização"

LangString CYBERPASTE_STARTUP_SUBTITLE 1033 "Choose how CyberPaste starts"
LangString CYBERPASTE_STARTUP_SUBTITLE 1034 "Elige cómo se inicia CyberPaste"
LangString CYBERPASTE_STARTUP_SUBTITLE 1031 "Wähle, wie CyberPaste startet"
LangString CYBERPASTE_STARTUP_SUBTITLE 1036 "Choisissez le démarrage de CyberPaste"
LangString CYBERPASTE_STARTUP_SUBTITLE 1040 "Scegli come avviare CyberPaste"
LangString CYBERPASTE_STARTUP_SUBTITLE 1046 "Escolha como o CyberPaste inicia"

LangString CYBERPASTE_START_WITH_WINDOWS 1033 "Start CyberPaste with Windows"
LangString CYBERPASTE_START_WITH_WINDOWS 1034 "Iniciar CyberPaste con Windows"
LangString CYBERPASTE_START_WITH_WINDOWS 1031 "CyberPaste mit Windows starten"
LangString CYBERPASTE_START_WITH_WINDOWS 1036 "Lancer CyberPaste avec Windows"
LangString CYBERPASTE_START_WITH_WINDOWS 1040 "Avvia CyberPaste con Windows"
LangString CYBERPASTE_START_WITH_WINDOWS 1046 "Iniciar o CyberPaste com o Windows"

LangString CYBERPASTE_START_WITH_WINDOWS_DESC 1033 "Launch CyberPaste in the background when you sign in to Windows. You can change this later in Settings."
LangString CYBERPASTE_START_WITH_WINDOWS_DESC 1034 "Abre CyberPaste en segundo plano al iniciar sesión en Windows. Puedes cambiar esto más adelante en Configuración."
LangString CYBERPASTE_START_WITH_WINDOWS_DESC 1031 "Startet CyberPaste im Hintergrund, wenn du dich bei Windows anmeldest. Du kannst dies später in den Einstellungen ändern."
LangString CYBERPASTE_START_WITH_WINDOWS_DESC 1036 "Lance CyberPaste en arrière-plan à l'ouverture de votre session Windows. Vous pourrez modifier ce choix plus tard dans Paramètres."
LangString CYBERPASTE_START_WITH_WINDOWS_DESC 1040 "Avvia CyberPaste in background quando accedi a Windows. Puoi modificare questa scelta più tardi in Impostazioni."
LangString CYBERPASTE_START_WITH_WINDOWS_DESC 1046 "Inicia o CyberPaste em segundo plano quando você entra no Windows. Você pode alterar isso mais tarde em Configurações."

; The installer owns the initial Start with Windows opt-in. Fresh installs
; start unchecked; an existing Run entry prechecks the page so an in-place
; upgrade keeps the choice and updates the executable path. Passive, update
; and silent installs skip the page and leave the registration untouched.
; The command matches quote_windows_run_command in src-tauri/src/lib.rs.
; Inserted by src-tauri/installer.nsi after the Start Menu page.
!macro CYBERPASTE_STARTUP_PAGE
  Var CyberPasteStartWithWindowsCheckbox
  Var CyberPasteStartWithWindowsState
  Var CyberPasteStartupPageShown
  Page custom CyberPasteStartupPage CyberPasteStartupLeave

  Function CyberPasteStartupPage
    StrCpy $CyberPasteStartupPageShown 0
    ${If} $PassiveMode = 1
    ${OrIf} $UpdateMode = 1
      Abort
    ${EndIf}
    StrCpy $CyberPasteStartupPageShown 1
    !insertmacro MUI_HEADER_TEXT "$(CYBERPASTE_STARTUP_TITLE)" "$(CYBERPASTE_STARTUP_SUBTITLE)"
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      Abort
    ${EndIf}
    ReadRegStr $1 HKCU "${CYBERPASTE_RUN_KEY}" "${CYBERPASTE_RUN_VALUE}"
    ${NSD_CreateCheckbox} 0 0 100% 12u "$(CYBERPASTE_START_WITH_WINDOWS)"
    Pop $CyberPasteStartWithWindowsCheckbox
    ${If} $1 != ""
      ${NSD_Check} $CyberPasteStartWithWindowsCheckbox
    ${EndIf}
    ${NSD_CreateLabel} 0 18u 100% 48u "$(CYBERPASTE_START_WITH_WINDOWS_DESC)"
    Pop $0
    nsDialogs::Show
  FunctionEnd

  Function CyberPasteStartupLeave
    ${NSD_GetState} $CyberPasteStartWithWindowsCheckbox $CyberPasteStartWithWindowsState
  FunctionEnd
!macroend

; Keep the header layout unchanged (text left, artwork right) now that a
; branded header bitmap replaces the default NSIS header icon control, which
; rendered the app icon distorted at non-default DPI settings.
!define MUI_HEADERIMAGE_RIGHT

!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    DeleteRegValue HKLM "${MANUPRODUCTKEY}" ""
    DeleteRegValue HKCU "${MANUPRODUCTKEY}" ""
    DeleteRegKey /ifempty HKLM "${MANUPRODUCTKEY}"
    DeleteRegKey /ifempty HKCU "${MANUPRODUCTKEY}"
    ; The Run entry points at the executable being removed. Updates keep it,
    ; matching the template's own app-data guard.
    DeleteRegValue HKCU "${CYBERPASTE_RUN_KEY}" "${CYBERPASTE_RUN_VALUE}"
  ${EndIf}
!macroend

; Add/Remove Programs "Comments": the Tauri NSIS template does not write it.
; Keep this line in sync with description in package.json.
!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "${UNINSTKEY}" "Comments" "Recall anything you have ever copied: text, code, images and files, entirely local."
  ${If} $CyberPasteStartupPageShown = 1
    ${If} $CyberPasteStartWithWindowsState = 1
      WriteRegStr HKCU "${CYBERPASTE_RUN_KEY}" "${CYBERPASTE_RUN_VALUE}" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" --autostart"
    ${Else}
      DeleteRegValue HKCU "${CYBERPASTE_RUN_KEY}" "${CYBERPASTE_RUN_VALUE}"
    ${EndIf}
  ${EndIf}
!macroend

!endif ; CYBERPASTE_INSTALLER_NSH
