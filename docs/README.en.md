# Go to Definition for OpenChamber

[Español](../README.md) · [Sample project](../examples/shop) · [Build and test](development.md)

Click `total` in `$this->pricing->total($items)` to open the PHP file that declares `Pricing::total()` and highlight the method. Follow another call or go back to your original cursor position, edits and undo history.

| Call in `Checkout.php` | Declaration in `Pricing.php` |
| --- | --- |
| ![Hovering over total on line 18](images/call.png) | ![The declaration on line 13 is highlighted](images/definition.png) |

## Install

1. Open **Settings → Extensions → Add extension** in OpenChamber 2.11.0 or later.
2. Paste the Git URL below or choose `openchamber-go-to-definition.zip` in the ZIP picker.
3. Choose **Add** and allow access to project files. Use the folder setting to limit the extension to selected projects.
4. Open a `.php` file from **Files**. Select the eye icon for **Preview** if the built-in source editor is showing. This extension runs in Files, so Settings may list it as having no panel.

```text
https://github.com/sergioSN/openchamber-go-to-definition.git
```

The compiled editor is included. No PHP runtime, Composer installation, Node.js, language server or AI model is needed to use it. It follows the host theme and has English and Spanish labels. Tested with OpenChamber Web 2.11.1 in Chromium. OpenChamber for VS Code does not load file editor extensions.

## Try it

Open [`examples/shop`](../examples/shop) as a project, then open [`src/Controller/Checkout.php`](../examples/shop/src/Controller/Checkout.php).

- Click `total` on line 18 to go to [`Pricing.php` line 13](../examples/shop/src/Service/Pricing.php#L13). Follow `Discount::apply` to [`Discount.php` line 9](../examples/shop/src/Support/Discount.php#L9).
- Return to the original file and click `formatPrice`. Its `use function` alias leads to [`money.php` line 7](../examples/shop/src/Support/money.php#L7).
- Use **Ctrl/Cmd + click** or **F12** at the cursor. Switch off the pointer button to reserve ordinary clicks for editing. Your click and wrapping preferences are saved on this device when supported.
- Use the toolbar arrows or **Alt + ← / →** to go back and forward. The arrow with a vertical bar returns to the original file. **Esc** cancels a lookup or dismisses a list of matches.

## Editing and permissions

Only the file opened from the tree is editable. OpenChamber owns its tab, manual save, autosave and line endings. If you save while viewing a definition, OpenChamber gets the original buffer. Other files open in full as read-only views. Click the path in the extension toolbar to copy it and use Files to open it for editing.

This extension uses the supported [file editor API](https://github.com/openchamber/openchamber/blob/main/packages/sdk/API.md#file-editors). SDK 2.11.1 cannot intercept clicks in the native source editor or open a native tab at a path and line. The `files` permission combines project read and write access. The extension uses `stat`, `listDir` and `readFile` for lookups. It never directly writes files, executes PHP or sends source code to external services.

## Coverage

Follows `use`, `use function` and `use const`, aliases, grouped imports, static and instance calls, typed properties, constructor injection, typed arguments and returns, local `new` assignments, inherited members and traits. It reads Composer PSR-4 rules, `autoload-dev`, `files`, simple classmap entries and installed package metadata.

Static analysis cannot always infer runtime types, magic methods, dynamic names or container bindings. Unknown calls can remain unresolved. Files over 2 million characters are outside the analysis limit. See [development notes](development.md) for lookup bounds and how to reproduce the integration test.

[MIT license](../LICENSE) · [Third-party notices](../NOTICE)
