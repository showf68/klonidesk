param([Parameter(Mandatory=$true)][string]$AgyPath)
$ErrorActionPreference = 'Stop'

# Lance agy.exe -p ok dans un vrai ConPTY Windows (invisible, 0 fenetre CMD, 0 paquet externe)
# afin que agy.exe reconnaisse un terminal interactif (GetConsoleMode) et accepte le code OAuth sur stdin.
$cs = @'
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

public static class KloniConPty {
    const uint EXTENDED_STARTUPINFO_PRESENT = 0x00080000;
    const uint CREATE_NO_WINDOW = 0x08000000;
    const int PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE = 0x00020016;
    const uint INFINITE = 0xFFFFFFFF;

    [StructLayout(LayoutKind.Sequential)]
    struct COORD { public short X; public short Y; }

    [StructLayout(LayoutKind.Sequential)]
    struct SECURITY_ATTRIBUTES {
        public int nLength;
        public IntPtr lpSecurityDescriptor;
        public int bInheritHandle;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct STARTUPINFO {
        public int cb;
        public string lpReserved;
        public string lpDesktop;
        public string lpTitle;
        public int dwX, dwY, dwXSize, dwYSize;
        public int dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
        public short wShowWindow, cbReserved2;
        public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct STARTUPINFOEX {
        public STARTUPINFO StartupInfo;
        public IntPtr lpAttributeList;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct PROCESS_INFORMATION {
        public IntPtr hProcess;
        public IntPtr hThread;
        public int dwProcessId;
        public int dwThreadId;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool CreatePipe(out IntPtr hRead, out IntPtr hWrite, ref SECURITY_ATTRIBUTES sa, uint size);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern int CreatePseudoConsole(COORD size, IntPtr hInput, IntPtr hOutput, uint flags, out IntPtr hPC);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern void ClosePseudoConsole(IntPtr hPC);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool InitializeProcThreadAttributeList(IntPtr lpAttributeList, int dwAttributeCount, int dwFlags, ref IntPtr lpSize);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool UpdateProcThreadAttribute(IntPtr lpAttributeList, uint dwFlags, IntPtr Attribute, IntPtr lpValue, IntPtr cbSize, IntPtr lpPreviousValue, IntPtr lpReturnSize);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern void DeleteProcThreadAttributeList(IntPtr lpAttributeList);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool CreateProcessW(string app, string cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string cwd, ref STARTUPINFOEX si, out PROCESS_INFORMATION pi);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool ReadFile(IntPtr hFile, byte[] buf, uint toRead, out uint read, IntPtr ov);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool WriteFile(IntPtr hFile, byte[] buf, uint toWrite, out uint written, IntPtr ov);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern uint WaitForSingleObject(IntPtr hHandle, uint ms);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool GetExitCodeProcess(IntPtr hProcess, out uint exitCode);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool CloseHandle(IntPtr hObject);

    public static int Run(string agyPath, string cwd) {
        SECURITY_ATTRIBUTES sa = new SECURITY_ATTRIBUTES();
        sa.nLength = Marshal.SizeOf(typeof(SECURITY_ATTRIBUTES));
        sa.bInheritHandle = 0;

        IntPtr inRead, inWrite, outRead, outWrite;
        if (!CreatePipe(out inRead, out inWrite, ref sa, 0)) throw new Exception("CreatePipe in: " + Marshal.GetLastWin32Error());
        if (!CreatePipe(out outRead, out outWrite, ref sa, 0)) throw new Exception("CreatePipe out: " + Marshal.GetLastWin32Error());

        COORD sz = new COORD { X = 1000, Y = 40 };
        IntPtr hPC;
        int hr = CreatePseudoConsole(sz, inRead, outWrite, 0, out hPC);
        CloseHandle(inRead);
        CloseHandle(outWrite);
        if (hr != 0) throw new Exception("CreatePseudoConsole hr=" + hr);

        IntPtr attrSize = IntPtr.Zero;
        InitializeProcThreadAttributeList(IntPtr.Zero, 1, 0, ref attrSize);
        IntPtr attrList = Marshal.AllocHGlobal(attrSize);
        try {
            if (!InitializeProcThreadAttributeList(attrList, 1, 0, ref attrSize))
                throw new Exception("InitializeProcThreadAttributeList: " + Marshal.GetLastWin32Error());
            if (!UpdateProcThreadAttribute(attrList, 0, (IntPtr)PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE, hPC, (IntPtr)IntPtr.Size, IntPtr.Zero, IntPtr.Zero))
                throw new Exception("UpdateProcThreadAttribute: " + Marshal.GetLastWin32Error());

            STARTUPINFOEX si = new STARTUPINFOEX();
            si.StartupInfo.cb = Marshal.SizeOf(typeof(STARTUPINFOEX));
            si.lpAttributeList = attrList;

            string cmd = "\"" + agyPath + "\" -p ok";
            PROCESS_INFORMATION pi;
            if (!CreateProcessW(null, cmd, IntPtr.Zero, IntPtr.Zero, false, EXTENDED_STARTUPINFO_PRESENT | CREATE_NO_WINDOW, IntPtr.Zero, cwd, ref si, out pi))
                throw new Exception("CreateProcessW: " + Marshal.GetLastWin32Error());

            Thread tOut = new Thread(() => {
                Stream stdout = Console.OpenStandardOutput();
                byte[] buf = new byte[4096];
                uint n;
                while (ReadFile(outRead, buf, (uint)buf.Length, out n, IntPtr.Zero) && n > 0) {
                    stdout.Write(buf, 0, (int)n);
                    stdout.Flush();
                }
            });
            tOut.IsBackground = true;
            tOut.Start();

            Thread tIn = new Thread(() => {
                try {
                    Stream stdin = Console.OpenStandardInput();
                    byte[] buf = new byte[4096];
                    int n;
                    while ((n = stdin.Read(buf, 0, buf.Length)) > 0) {
                        uint w;
                        if (!WriteFile(inWrite, buf, (uint)n, out w, IntPtr.Zero)) break;
                    }
                } catch {}
            });
            tIn.IsBackground = true;
            tIn.Start();

            WaitForSingleObject(pi.hProcess, INFINITE);
            uint code = 0;
            GetExitCodeProcess(pi.hProcess, out code);

            ClosePseudoConsole(hPC);
            tOut.Join(1500);
            CloseHandle(outRead);
            CloseHandle(inWrite);
            CloseHandle(pi.hThread);
            CloseHandle(pi.hProcess);
            DeleteProcThreadAttributeList(attrList);
            return (int)code;
        } finally {
            Marshal.FreeHGlobal(attrList);
        }
    }
}
'@

Add-Type -TypeDefinition $cs -Language CSharp
$rc = [KloniConPty]::Run($AgyPath, $env:TEMP)
exit $rc
