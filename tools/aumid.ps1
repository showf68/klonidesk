# Identite propre dans la barre des taches pour la fenetre KloniDesk (sinon Windows la range sous Chrome).
#   aumid.ps1 -Show                      -> affiche l'identite des fenetres « KloniDesk »
#   aumid.ps1 -Apply [-WaitSec 15]        -> donne aux fenetres « KloniDesk » l'identite ShowF.KloniDesk
#                                          + commande de relance (le raccourci) + icone, pour l'epinglage
#   aumid.ps1 -Watch                      -> reste en tache de fond (1 seule) et repose l'identite des qu'une fenetre la perd
#   aumid.ps1 -Lnk <raccourci.lnk>        -> ecrit la meme identite dans un raccourci (epingle = meme bouton)
param([switch]$Show, [switch]$Apply, [switch]$Watch, [int]$WaitSec = 15, [string]$Lnk, [string]$ReadLnk)
$ID = 'ShowF.KloniDesk'
$dir = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$icon = Join-Path $dir 'klonidesk.ico'
$relaunch = '"' + $env:WINDIR + '\System32\wscript.exe" "' + (Join-Path $dir 'KloniDesk.vbs') + '"'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class Aumid {
  [StructLayout(LayoutKind.Sequential, Pack = 4)] public struct PROPERTYKEY { public Guid fmtid; public uint pid; }
  [StructLayout(LayoutKind.Explicit, Size = 24)] public struct PROPVARIANT { [FieldOffset(0)] public ushort vt; [FieldOffset(8)] public IntPtr p; }
  [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IPropertyStore {
    [PreserveSig] int GetCount(out uint c); [PreserveSig] int GetAt(uint i, out PROPERTYKEY k);
    [PreserveSig] int GetValue(ref PROPERTYKEY k, out PROPVARIANT v); [PreserveSig] int SetValue(ref PROPERTYKEY k, ref PROPVARIANT v); [PreserveSig] int Commit();
  }
  [DllImport("shell32.dll")] static extern int SHGetPropertyStoreForWindow(IntPtr hwnd, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IPropertyStore ps);
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHGetPropertyStoreFromParsingName(string path, IntPtr bc, int flags, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IPropertyStore ps);
  [DllImport("ole32.dll")] static extern int PropVariantClear(ref PROPVARIANT v);
  static Guid IID = new Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99");
  static PROPERTYKEY K(uint pid) { var k = new PROPERTYKEY(); k.fmtid = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"); k.pid = pid; return k; }
  static int Put(IPropertyStore ps, uint pid, string val) {
    var k = K(pid); var v = new PROPVARIANT(); v.vt = 31; v.p = Marshal.StringToCoTaskMemUni(val);
    int hr = ps.SetValue(ref k, ref v); PropVariantClear(ref v); return hr;
  }
  public static string Title(IntPtr h) { var t = new System.Text.StringBuilder(512); GetWindowText(h, t, 512); return t.ToString(); }
  public static string Get(IntPtr h) {
    IPropertyStore ps; if (SHGetPropertyStoreForWindow(h, ref IID, out ps) != 0) return null;
    var k = K(5); PROPVARIANT v; ps.GetValue(ref k, out v);
    string s = v.vt == 31 ? Marshal.PtrToStringUni(v.p) : ""; PropVariantClear(ref v); return s;
  }
  // 5 = ID, 2 = commande de relance, 3 = icone de relance, 4 = nom affiche
  public static int SetWindow(IntPtr h, string id, string cmd, string icon, string name) {
    IPropertyStore ps; int hr = SHGetPropertyStoreForWindow(h, ref IID, out ps); if (hr != 0) return hr;
    Put(ps, 2, cmd); if (icon != null) Put(ps, 3, icon); Put(ps, 4, name);
    return Put(ps, 5, id); // l'ID en dernier : Windows relit les autres proprietes a ce moment
  }
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, System.Text.StringBuilder s, int n);
  // Toutes les fenetres visibles de Chrome dont le titre contient le texte (une fenetre --app partage le processus de Chrome)
  public static IntPtr[] Find(string part) {
    var list = new System.Collections.Generic.List<IntPtr>();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      var t = new System.Text.StringBuilder(512); GetWindowText(h, t, 512);
      var c = new System.Text.StringBuilder(256); GetClassName(h, c, 256);
      string tt = t.ToString(); if ((tt == part || tt.StartsWith(part + " - ")) && !tt.Contains(" - Google Chrome") && !tt.Contains(" - Microsoft") && c.ToString().StartsWith("Chrome_WidgetWin")) list.Add(h);
      return true;
    }, IntPtr.Zero);
    return list.ToArray();
  }
  public static string GetFile(string path) {
    IPropertyStore ps; if (SHGetPropertyStoreFromParsingName(path, IntPtr.Zero, 0, ref IID, out ps) != 0) return "(illisible)";
    var k = K(5); PROPVARIANT v; ps.GetValue(ref k, out v);
    string s = v.vt == 31 ? Marshal.PtrToStringUni(v.p) : ""; PropVariantClear(ref v); return s;
  }
  // Raccourci : la seule methode fiable = objet ShellLink + son IPropertyStore + IPersistFile.Save
  [ComImport, Guid("00021401-0000-0000-C000-000000000046")] class CShellLink { }
  [ComImport, Guid("0000010b-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPersistFile { int GetClassID(out Guid g); [PreserveSig] int IsDirty(); void Load([MarshalAs(UnmanagedType.LPWStr)] string f, int m); void Save([MarshalAs(UnmanagedType.LPWStr)] string f, bool r); void SaveCompleted([MarshalAs(UnmanagedType.LPWStr)] string f); void GetCurFile([MarshalAs(UnmanagedType.LPWStr)] out string f); }
  public static string LnkGet(string path) {
    var o = new CShellLink(); ((IPersistFile)o).Load(path, 0);
    var ps = (IPropertyStore)o; var k = K(5); PROPVARIANT v; ps.GetValue(ref k, out v);
    string s = v.vt == 31 ? Marshal.PtrToStringUni(v.p) : ""; PropVariantClear(ref v); return s;
  }
  public static int LnkSet(string path, string id) {
    var o = new CShellLink(); var pf = (IPersistFile)o; pf.Load(path, 2 /*STGM_READWRITE*/);
    var ps = (IPropertyStore)o; int hr = Put(ps, 5, id); if (hr < 0) return hr; hr = ps.Commit(); if (hr < 0) return hr;
    pf.Save(path, true); return 0;
  }
  public static int SetFile(string path, string id) {
    IPropertyStore ps; int hr = SHGetPropertyStoreFromParsingName(path, IntPtr.Zero, 2, ref IID, out ps); if (hr != 0) return hr;
    hr = Put(ps, 5, id); if (hr == 0) hr = ps.Commit(); return hr;
  }
}
"@
function Windows { [Aumid]::Find('KloniDesk') }
if ($Show) { Windows | ForEach-Object { "fenetre {0} '{1}' -> '{2}'" -f $_, [Aumid]::Title($_), [Aumid]::Get($_) } }
if ($Apply) {
  $iconRes = if (Test-Path $icon) { "$icon,0" } else { $null }
  $t0 = Get-Date; $done = 0
  while (((Get-Date) - $t0).TotalSeconds -lt $WaitSec) {
    foreach ($w in Windows) { if ([Aumid]::Get($w) -ne $ID) { $hr = [Aumid]::SetWindow($w, $ID, $relaunch, $iconRes, 'KloniDesk'); "SetWindow {0} -> 0x{1:X}" -f $w, $hr }; $done++ }
    if ($done) { break }; Start-Sleep -Milliseconds 400
  }
  "fenetres traitees : $done"
}
if ($Watch) {
  # Une seule veille (mutex) : Chrome rend SON identite a la fenetre apres chaque chargement/relance, a un moment imprevisible
  # 06/12 : la veille vit et meurt avec SON serveur (lancee non detachee). A une relance, la nouvelle peut demarrer avant la mort
  # de l'ancienne : elle ATTEND le verrou au lieu de sortir (sinon : plus aucune veille, icone de Chrome, epingle qui ouvre Chrome)
  $created = $false; $mx = New-Object System.Threading.Mutex($true, 'Global\KloniDeskAumidWatch', [ref]$created)
  if (-not $created) { try { [void]$mx.WaitOne() } catch [System.Threading.AbandonedMutexException] { <# l'ancienne veille est morte : le verrou est a nous #> } }
  $iconRes = if (Test-Path $icon) { "$icon,0" } else { $null }
  while ($true) {
    foreach ($w in Windows) { if ([Aumid]::Get($w) -ne $ID) { [void][Aumid]::SetWindow($w, $ID, $relaunch, $iconRes, 'KloniDesk') } }
    Start-Sleep -Seconds 2
  }
}
if ($Lnk) { "raccourci {0} -> 0x{1:X}" -f $Lnk, [Aumid]::LnkSet($Lnk, $ID) }
if ($ReadLnk) { Get-ChildItem $ReadLnk | ForEach-Object { "{0} -> '{1}'" -f $_.FullName, [Aumid]::LnkGet($_.FullName) } }
