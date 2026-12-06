' Lance KloniDesk sans fenetre de console (le serveur Node ouvre la fenetre Chrome).
Set sh = CreateObject("WScript.Shell")
dir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
sh.Run "node """ & dir & "\kloni.js""", 0, False
