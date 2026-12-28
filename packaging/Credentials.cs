using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;

internal static class Credentials
{
    static byte[] ReadPassword()
    {
        char[] chars = new char[4096];
        int count = 0;
        try
        {
            while (true)
            {
                var key = Console.ReadKey(true);
                if (key.Key == ConsoleKey.Escape) return null;
                if (key.Key == ConsoleKey.Enter) return Encoding.UTF8.GetBytes(chars, 0, count);
                if (key.Key == ConsoleKey.Backspace)
                {
                    if (count > 0) chars[--count] = '\0';
                }
                else if (!Char.IsControl(key.KeyChar))
                {
                    if (count == chars.Length) return null;
                    chars[count++] = key.KeyChar;
                }
            }
        }
        finally { Array.Clear(chars, 0, chars.Length); }
    }

    static int Main(string[] args)
    {
        byte[] input = null, output = null;
        try
        {
            if (args.Length != 1 || !Console.IsOutputRedirected) return 1;
            if (args[0] == "prompt")
            {
                if (Console.IsInputRedirected) return 1;
                output = ReadPassword();
                if (output == null) return 3;
            }
            else
            {
                if (!Console.IsInputRedirected) return 1;
                using (var buffer = new MemoryStream())
                {
                    Console.OpenStandardInput().CopyTo(buffer);
                    input = buffer.ToArray();
                    Array.Clear(buffer.GetBuffer(), 0, (int)buffer.Length);
                }
                if (args[0] == "Protect")
                    output = ProtectedData.Protect(input, null, DataProtectionScope.CurrentUser);
                else if (args[0] == "Unprotect")
                    output = ProtectedData.Unprotect(input, null, DataProtectionScope.CurrentUser);
                else return 1;
            }
            Console.OpenStandardOutput().Write(output, 0, output.Length);
            return 0;
        }
        catch (CryptographicException) { return 2; }
        catch { return 1; }
        finally
        {
            if (input != null) Array.Clear(input, 0, input.Length);
            if (output != null) Array.Clear(output, 0, output.Length);
        }
    }
}
