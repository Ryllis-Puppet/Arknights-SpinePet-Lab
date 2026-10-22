[CmdletBinding()]
param(
  [string]$OutputCsv = ""
)

$ErrorActionPreference = "Stop"

$source = @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class Stage4aDxgiAdapters
{
    [StructLayout(LayoutKind.Sequential)]
    public struct LUID
    {
        public uint LowPart;
        public int HighPart;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct DXGI_ADAPTER_DESC1
    {
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
        public string Description;
        public uint VendorId;
        public uint DeviceId;
        public uint SubSysId;
        public uint Revision;
        public UIntPtr DedicatedVideoMemory;
        public UIntPtr DedicatedSystemMemory;
        public UIntPtr SharedSystemMemory;
        public LUID AdapterLuid;
        public uint Flags;
    }

    [ComImport]
    [Guid("29038f61-3839-4626-91fd-086879011a05")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IDXGIAdapter1
    {
        [PreserveSig] int SetPrivateData(ref Guid name, uint dataSize, IntPtr data);
        [PreserveSig] int SetPrivateDataInterface(ref Guid name, IntPtr unknown);
        [PreserveSig] int GetPrivateData(ref Guid name, ref uint dataSize, IntPtr data);
        [PreserveSig] int GetParent(ref Guid riid, out IntPtr parent);
        [PreserveSig] int EnumOutputs(uint output, out IntPtr outputInterface);
        [PreserveSig] int GetDesc(out IntPtr description);
        [PreserveSig] int CheckInterfaceSupport(ref Guid interfaceName, out long userModeDriverVersion);
        [PreserveSig] int GetDesc1(out DXGI_ADAPTER_DESC1 description);
    }

    [ComImport]
    [Guid("770aae78-f26f-4dba-a829-253c83d1b387")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IDXGIFactory1
    {
        [PreserveSig] int SetPrivateData(ref Guid name, uint dataSize, IntPtr data);
        [PreserveSig] int SetPrivateDataInterface(ref Guid name, IntPtr unknown);
        [PreserveSig] int GetPrivateData(ref Guid name, ref uint dataSize, IntPtr data);
        [PreserveSig] int GetParent(ref Guid riid, out IntPtr parent);
        [PreserveSig] int EnumAdapters(uint adapter, out IntPtr adapterInterface);
        [PreserveSig] int MakeWindowAssociation(IntPtr windowHandle, uint flags);
        [PreserveSig] int GetWindowAssociation(out IntPtr windowHandle);
        [PreserveSig] int CreateSwapChain(IntPtr device, IntPtr description, out IntPtr swapChain);
        [PreserveSig] int CreateSoftwareAdapter(IntPtr module, out IntPtr adapter);
        [PreserveSig] int EnumAdapters1(uint adapter, out IDXGIAdapter1 adapterInterface);
        [return: MarshalAs(UnmanagedType.Bool)] bool IsCurrent();
    }

    [DllImport("dxgi.dll", ExactSpelling = true)]
    private static extern int CreateDXGIFactory1(ref Guid riid, out IDXGIFactory1 factory);

    public sealed class AdapterInfo
    {
        public int Index { get; set; }
        public string Description { get; set; }
        public uint VendorId { get; set; }
        public uint DeviceId { get; set; }
        public uint SubSysId { get; set; }
        public uint Revision { get; set; }
        public uint LuidLow { get; set; }
        public int LuidHigh { get; set; }
        public ulong DedicatedVideoMemory { get; set; }
        public ulong DedicatedSystemMemory { get; set; }
        public ulong SharedSystemMemory { get; set; }
        public uint Flags { get; set; }
    }

    public static AdapterInfo[] Enumerate()
    {
        Guid iid = typeof(IDXGIFactory1).GUID;
        IDXGIFactory1 factory;
        int hr = CreateDXGIFactory1(ref iid, out factory);
        if (hr < 0) Marshal.ThrowExceptionForHR(hr);

        var result = new List<AdapterInfo>();
        try
        {
            for (uint index = 0; ; index++)
            {
                IDXGIAdapter1 adapter;
                hr = factory.EnumAdapters1(index, out adapter);
                if (hr == unchecked((int)0x887A0002)) break;
                if (hr < 0) Marshal.ThrowExceptionForHR(hr);
                try
                {
                    DXGI_ADAPTER_DESC1 desc;
                    hr = adapter.GetDesc1(out desc);
                    if (hr < 0) Marshal.ThrowExceptionForHR(hr);
                    result.Add(new AdapterInfo {
                        Index = (int)index,
                        Description = desc.Description,
                        VendorId = desc.VendorId,
                        DeviceId = desc.DeviceId,
                        SubSysId = desc.SubSysId,
                        Revision = desc.Revision,
                        LuidLow = desc.AdapterLuid.LowPart,
                        LuidHigh = desc.AdapterLuid.HighPart,
                        DedicatedVideoMemory = desc.DedicatedVideoMemory.ToUInt64(),
                        DedicatedSystemMemory = desc.DedicatedSystemMemory.ToUInt64(),
                        SharedSystemMemory = desc.SharedSystemMemory.ToUInt64(),
                        Flags = desc.Flags
                    });
                }
                finally
                {
                    if (adapter != null && Marshal.IsComObject(adapter)) Marshal.ReleaseComObject(adapter);
                }
            }
        }
        finally
        {
            if (factory != null && Marshal.IsComObject(factory)) Marshal.ReleaseComObject(factory);
        }
        return result.ToArray();
    }
}
'@

if (-not ("Stage4aDxgiAdapters" -as [type])) {
  Add-Type -TypeDefinition $source -Language CSharp
}

$rows = @([Stage4aDxgiAdapters]::Enumerate() | ForEach-Object {
  [pscustomobject]@{
    DxgiIndex = $_.Index
    Description = $_.Description
    VendorId = ('0x{0:X4}' -f $_.VendorId)
    DeviceId = ('0x{0:X4}' -f $_.DeviceId)
    SubSysId = ('0x{0:X8}' -f $_.SubSysId)
    Revision = $_.Revision
    CounterLuid = ('0x{0:X8}_0x{1:X8}' -f ([uint32]$_.LuidHigh), $_.LuidLow)
    LuidHighSigned = $_.LuidHigh
    LuidLowUnsigned = $_.LuidLow
    DedicatedVideoMemoryBytes = $_.DedicatedVideoMemory
    DedicatedSystemMemoryBytes = $_.DedicatedSystemMemory
    SharedSystemMemoryBytes = $_.SharedSystemMemory
    Flags = $_.Flags
  }
})

if (-not [string]::IsNullOrWhiteSpace($OutputCsv)) {
  $fullPath = [System.IO.Path]::GetFullPath($OutputCsv)
  $parent = Split-Path -Parent $fullPath
  New-Item -ItemType Directory -Path $parent -Force | Out-Null
  $rows | Export-Csv -LiteralPath $fullPath -NoTypeInformation -Encoding utf8
}

$rows
