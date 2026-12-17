import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { trackEvent } from '../utils/Analytics';
import { openConsentBanner } from './ConsentBanner';
import {
  DELIMITERS,
  EXPORT_FORMATS,
  MAX_FILE_SIZE,
  baseName,
  exportData,
  fileExtension,
  isXlsx,
  makeZip,
  mimeType,
  saveBlob,
  sizeBucket,
  workbookToSheets,
} from '../utils/convert';

const delimiterName = (char) =>
  Object.keys(DELIMITERS).find((k) => DELIMITERS[k].char === char) || 'comma';

const XLSXConverter = () => {
  const [sheetsData, setSheetsData] = useState([]);
  const [fileName, setFileName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selectedSheet, setSelectedSheet] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressMessage, setProgressMessage] = useState('');
  const [delimiter, setDelimiter] = useState(',');
  const [exportFormat, setExportFormat] = useState('csv');
  const [batchFiles, setBatchFiles] = useState([]);
  const [batchMode, setBatchMode] = useState(false);

  useEffect(() => {
    document.title = 'XLSX to CSV Converter – free, private, in your browser';
  }, []);

  const exportOpts = (tableName) => ({ delimiter, tableName });
  const exportParams = () => ({
    export_format: exportFormat,
    ...(exportFormat === 'csv' ? { delimiter: delimiterName(delimiter) } : {}),
  });

  const changeExportFormat = (format) => {
    setExportFormat(format);
    trackEvent('export_format_change', { export_format: format });
  };

  const changeDelimiter = (char) => {
    setDelimiter(char);
    trackEvent('delimiter_change', { delimiter: delimiterName(char) });
  };

  const changeMode = (batch) => {
    setBatchMode(batch);
    trackEvent('mode_change', { mode: batch ? 'batch' : 'single' });
  };

  const processFile = async (file, uploadMethod) => {
    if (!file) return;

    if (!isXlsx(file)) {
      setError('Please select a valid XLSX file');
      trackEvent('conversion_error', { error_type: 'invalid_type', mode: 'single' });
      return;
    }

    if (file.size > MAX_FILE_SIZE) {
      const sizeMB = (file.size / (1024 * 1024)).toFixed(2);
      setError(`File is too large (${sizeMB}MB). Maximum file size is 50MB.`);
      trackEvent('conversion_error', { error_type: 'too_large', mode: 'single', file_size: sizeBucket(file.size) });
      return;
    }

    setLoading(true);
    setError('');
    setFileName(baseName(file.name));
    setSheetsData([]);
    setSelectedSheet(0);
    setProgressMessage('Reading workbook...');
    setProgress(20);

    const started = performance.now();
    trackEvent('conversion_start', { mode: 'single', upload_method: uploadMethod, file_size: sizeBucket(file.size) });

    try {
      const sheets = await workbookToSheets(file);
      setProgress(100);
      setProgressMessage('Conversion complete!');
      setSheetsData(sheets);

      trackEvent('conversion_complete', {
        mode: 'single',
        file_size: sizeBucket(file.size),
        sheet_count: sheets.length,
        row_count: sheets.reduce((n, s) => n + s.rowCount, 0),
        duration_ms: Math.round(performance.now() - started),
      });
    } catch (err) {
      console.error('Conversion failed:', err);
      setError(err.message || 'Error converting file');
      trackEvent('conversion_error', { error_type: 'parse_error', mode: 'single', file_size: sizeBucket(file.size) });
    } finally {
      setLoading(false);
      setTimeout(() => {
        setProgress(0);
        setProgressMessage('');
      }, 2000);
    }
  };

  const queueBatchFiles = (fileList, uploadMethod) => {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    setBatchMode(true);
    setBatchFiles((prev) => {
      const nextId = prev.reduce((m, f) => Math.max(m, f.id + 1), 0);
      return [
        ...prev,
        ...files.map((file, i) => ({
          id: nextId + i,
          file,
          name: file.name,
          status: 'pending', // pending, processing, completed, error
          progress: 0,
          sheets: [],
          error: null,
        })),
      ];
    });

    trackEvent('batch_files_added', { file_count: files.length, upload_method: uploadMethod });
  };

  const handleFileChange = async (event) => {
    await processFile(event.target.files[0], 'file_picker');
    event.target.value = '';
  };

  const handleMultiFileChange = (event) => {
    queueBatchFiles(event.target.files, 'file_picker');
    event.target.value = '';
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    const { files } = e.dataTransfer;
    if (!files || files.length === 0) return;
    if (batchMode || files.length > 1) {
      queueBatchFiles(files, 'drag_drop');
    } else {
      processFile(files[0], 'drag_drop');
    }
  };

  const sheetFileName = (base, sheetName) => `${base}_${sheetName}.${fileExtension(exportFormat, delimiter)}`;

  const downloadFile = (sheetData) => {
    const content = exportData(sheetData.data, exportFormat, exportOpts(fileName));
    saveBlob(new Blob([content], { type: mimeType(exportFormat) }), sheetFileName(fileName, sheetData.name));
    trackEvent('export_download', { ...exportParams(), scope: 'sheet', sheet_count: 1, row_count: sheetData.rowCount });
  };

  const downloadAllSheets = () => {
    sheetsData.forEach((sheet) => {
      const content = exportData(sheet.data, exportFormat, exportOpts(fileName));
      saveBlob(new Blob([content], { type: mimeType(exportFormat) }), sheetFileName(fileName, sheet.name));
    });
    trackEvent('export_download', { ...exportParams(), scope: 'all_sheets', sheet_count: sheetsData.length });
  };

  const downloadAllSheetsAsZip = async () => {
    const blob = await makeZip(
      sheetsData.map((sheet) => ({
        name: sheetFileName(fileName, sheet.name),
        content: exportData(sheet.data, exportFormat, exportOpts(fileName)),
      }))
    );
    saveBlob(blob, `${fileName}_all_sheets.zip`);
    trackEvent('export_download', { ...exportParams(), scope: 'all_sheets_zip', sheet_count: sheetsData.length });
  };

  const updateBatchFile = (id, patch) =>
    setBatchFiles((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));

  const processBatchFiles = async () => {
    const pending = batchFiles.filter((f) => f.status === 'pending');
    let ok = 0;
    let failed = 0;
    const started = performance.now();

    for (const entry of pending) {
      if (!isXlsx(entry.file)) {
        updateBatchFile(entry.id, { status: 'error', error: 'Invalid file type' });
        failed++;
        continue;
      }
      if (entry.file.size > MAX_FILE_SIZE) {
        const sizeMB = (entry.file.size / (1024 * 1024)).toFixed(2);
        updateBatchFile(entry.id, { status: 'error', error: `File too large (${sizeMB}MB)` });
        failed++;
        continue;
      }

      updateBatchFile(entry.id, { status: 'processing', progress: 30 });
      try {
        const sheets = await workbookToSheets(entry.file);
        updateBatchFile(entry.id, { status: 'completed', progress: 100, sheets });
        ok++;
      } catch (err) {
        updateBatchFile(entry.id, { status: 'error', error: err.message || 'Processing error' });
        failed++;
      }
    }

    trackEvent('batch_complete', {
      file_count: pending.length,
      success_count: ok,
      error_count: failed,
      duration_ms: Math.round(performance.now() - started),
    });
  };

  const downloadBatchAsZip = async () => {
    const done = batchFiles.filter((f) => f.status === 'completed');
    const entries = done.flatMap((f) =>
      f.sheets.map((sheet) => ({
        name: sheetFileName(baseName(f.name), sheet.name),
        content: exportData(sheet.data, exportFormat, exportOpts(baseName(f.name))),
      }))
    );
    saveBlob(await makeZip(entries), `batch_export_${Date.now()}.zip`);
    trackEvent('export_download', { ...exportParams(), scope: 'batch_zip', file_count: done.length, sheet_count: entries.length });
  };

  const clearBatch = () => {
    setBatchFiles([]);
    setBatchMode(false);
  };

  const selectClass =
    'flex-1 border rounded-md px-3 py-2 bg-white focus:ring-2 focus:ring-blue-500 focus:border-blue-500';

  const exportOptions = (
    <div className="grid md:grid-cols-2 gap-4">
      <div className="flex items-center space-x-4 bg-gray-50 p-4 rounded-lg">
        <label htmlFor="export-format" className="font-medium text-gray-700 whitespace-nowrap">Export Format:</label>
        <select
          id="export-format"
          value={exportFormat}
          onChange={(e) => changeExportFormat(e.target.value)}
          className={selectClass}
        >
          {Object.entries(EXPORT_FORMATS).map(([key, f]) => (
            <option key={key} value={key}>{f.label}</option>
          ))}
        </select>
      </div>
      {exportFormat === 'csv' && (
        <div className="flex items-center space-x-4 bg-gray-50 p-4 rounded-lg">
          <label htmlFor="delimiter" className="font-medium text-gray-700">Delimiter:</label>
          <select
            id="delimiter"
            value={delimiterName(delimiter)}
            onChange={(e) => changeDelimiter(DELIMITERS[e.target.value].char)}
            className={selectClass}
          >
            {Object.entries(DELIMITERS).map(([key, d]) => (
              <option key={key} value={key}>{d.label}</option>
            ))}
          </select>
        </div>
      )}
    </div>
  );

  return (
    <>
      <div className="min-h-screen bg-gradient-to-b from-gray-50 to-white">
        {/* Header */}
        <header className="bg-white shadow-sm">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
            <div className="flex justify-between items-center">
              <div className="flex items-center">
                {/* Replace with your logo */}
                <div className="w-10 h-10 bg-blue-600 rounded-lg flex items-center justify-center">
                  <span className="text-white font-bold">XC</span>
                </div>
                <h1 className="ml-3 text-xl font-bold text-gray-900">XLSX Converter</h1>
              </div>
              <nav className="flex space-x-4">
                <a href="#features" className="text-gray-500 hover:text-gray-900">Features</a>
                <a href="#how-it-works" className="text-gray-500 hover:text-gray-900">How it works</a>
                <a href="#contact" className="text-gray-500 hover:text-gray-900">Contact</a>
              </nav>
            </div>
          </div>
        </header>

        <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
          {/* Hero Section */}
          <div className="text-center mb-12">
            <h2 className="text-4xl font-extrabold text-gray-900 mb-4">
              Convert Excel Files to CSV
            </h2>
            <p className="text-xl text-gray-600 max-w-2xl mx-auto">
              Fast, secure, and free Excel to CSV converter. Works with multiple sheets, 
              handles complex formats, and runs entirely in your browser.
            </p>
          </div>

          {/* Main Converter Card */}
          <div className="bg-white rounded-xl shadow-xl p-6 mb-12">
            <div className="space-y-6">
              {/* Mode Toggle */}
              {!loading && sheetsData.length === 0 && batchFiles.length === 0 && (
                <div className="flex items-center justify-center space-x-4 p-4 bg-gray-50 rounded-lg">
                  <button
                    onClick={() => changeMode(false)}
                    className={`px-4 py-2 rounded-md font-medium transition-colors ${
                      !batchMode
                        ? 'bg-blue-600 text-white'
                        : 'bg-white text-gray-700 hover:bg-gray-100'
                    }`}
                  >
                    Single File
                  </button>
                  <button
                    onClick={() => changeMode(true)}
                    className={`px-4 py-2 rounded-md font-medium transition-colors ${
                      batchMode
                        ? 'bg-blue-600 text-white'
                        : 'bg-white text-gray-700 hover:bg-gray-100'
                    }`}
                  >
                    Batch Processing
                  </button>
                </div>
              )}

              {/* File Upload Section */}
              <div
                className={`flex flex-col items-center justify-center p-6 border-2 border-dashed rounded-lg transition-all ${
                  isDragging
                    ? 'border-blue-500 bg-blue-50'
                    : 'border-gray-300 hover:border-gray-400'
                }`}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
              >
                <input
                  type="file"
                  accept=".xlsx"
                  multiple={batchMode}
                  onChange={batchMode ? handleMultiFileChange : handleFileChange}
                  className="block w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
                />
                <p className="mt-2 text-sm text-gray-500">
                  {isDragging
                    ? 'Drop your file here'
                    : batchMode
                    ? 'Select multiple XLSX files for batch processing'
                    : 'Drag and drop your XLSX file here or click to browse'}
                </p>
                <p className="mt-1 text-xs text-gray-400">
                  Maximum file size: 50MB per file
                </p>
              </div>

              {/* Export Format & Delimiter Selectors */}
              {!loading && sheetsData.length === 0 && exportOptions}

              {error && (
                <div className="bg-red-50 border border-red-200 rounded-md p-4">
                  <p className="text-red-600 text-sm">{error}</p>
                </div>
              )}

              {loading && (
                <div className="space-y-4 py-8">
                  <div className="flex items-center justify-center">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
                    <span className="ml-3 text-gray-600">{progressMessage || 'Converting...'}</span>
                  </div>
                  {progress > 0 && (
                    <div className="w-full bg-gray-200 rounded-full h-2.5">
                      <div
                        className="bg-blue-600 h-2.5 rounded-full transition-all duration-300"
                        style={{ width: `${progress}%` }}
                      ></div>
                    </div>
                  )}
                  {progress > 0 && (
                    <p className="text-center text-sm text-gray-500">{progress}%</p>
                  )}
                </div>
              )}

              {/* Batch Processing Queue */}
              {batchFiles.length > 0 && (
                <div className="space-y-6">
                  <div className="flex items-center justify-between">
                    <h3 className="text-lg font-semibold text-gray-900">
                      Batch Processing ({batchFiles.filter(f => f.status === 'completed').length}/{batchFiles.length} completed)
                    </h3>
                    <div className="flex space-x-2">
                      {batchFiles.some(f => f.status === 'pending') && (
                        <button
                          onClick={processBatchFiles}
                          className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors"
                        >
                          Process All
                        </button>
                      )}
                      {batchFiles.some(f => f.status === 'completed') && (
                        <button
                          onClick={downloadBatchAsZip}
                          className="px-4 py-2 bg-green-600 text-white rounded-md hover:bg-green-700 transition-colors"
                        >
                          Download ZIP
                        </button>
                      )}
                      <button
                        onClick={clearBatch}
                        className="px-4 py-2 bg-gray-600 text-white rounded-md hover:bg-gray-700 transition-colors"
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  <div className="space-y-3">
                    {batchFiles.map((fileEntry) => (
                      <div
                        key={fileEntry.id}
                        className="bg-gray-50 rounded-lg p-4 border border-gray-200"
                      >
                        <div className="flex items-center justify-between mb-2">
                          <span className="font-medium text-gray-900">{fileEntry.name}</span>
                          <span className={`px-2 py-1 rounded text-xs font-medium ${
                            fileEntry.status === 'completed' ? 'bg-green-100 text-green-800' :
                            fileEntry.status === 'processing' ? 'bg-blue-100 text-blue-800' :
                            fileEntry.status === 'error' ? 'bg-red-100 text-red-800' :
                            'bg-gray-100 text-gray-800'
                          }`}>
                            {fileEntry.status}
                          </span>
                        </div>
                        {fileEntry.status === 'processing' && (
                          <div className="w-full bg-gray-200 rounded-full h-2">
                            <div
                              className="bg-blue-600 h-2 rounded-full transition-all duration-300"
                              style={{ width: `${fileEntry.progress}%` }}
                            ></div>
                          </div>
                        )}
                        {fileEntry.status === 'completed' && (
                          <p className="text-sm text-gray-600">
                            {fileEntry.sheets.length} sheet(s), {fileEntry.sheets.reduce((sum, s) => sum + s.rowCount, 0)} total rows
                          </p>
                        )}
                        {fileEntry.status === 'error' && (
                          <p className="text-sm text-red-600">{fileEntry.error}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Sheets Section */}
              {sheetsData.length > 0 && (
                <div className="space-y-6">
                  {exportOptions}

                  {/* Sheet Controls */}
                  <div className="flex flex-col space-y-4">
                    <div className="flex items-center space-x-4 bg-gray-50 p-4 rounded-lg">
                      <div className="flex-1 flex items-center space-x-4">
                        <label className="font-medium whitespace-nowrap text-gray-700">Sheet:</label>
                        <select
                          value={selectedSheet}
                          onChange={(e) => setSelectedSheet(Number(e.target.value))}
                          className="flex-1 border rounded-md px-3 py-2 bg-white focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                        >
                          {sheetsData.map((sheet, index) => (
                            <option key={index} value={index}>
                              {sheet.name} ({sheet.rowCount} rows)
                            </option>
                          ))}
                        </select>
                        <button
                          onClick={() => downloadFile(sheetsData[selectedSheet])}
                          className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap focus:ring-2 focus:ring-offset-2 focus:ring-blue-500"
                        >
                          Download Sheet
                        </button>
                      </div>
                    </div>

                    <div className="grid md:grid-cols-2 gap-4">
                      <button
                        onClick={downloadAllSheets}
                        className="px-4 py-3 bg-green-600 text-white rounded-md hover:bg-green-700 transition-colors font-medium focus:ring-2 focus:ring-offset-2 focus:ring-green-500"
                      >
                        Download All (Separate Files)
                      </button>
                      <button
                        onClick={downloadAllSheetsAsZip}
                        className="px-4 py-3 bg-purple-600 text-white rounded-md hover:bg-purple-700 transition-colors font-medium focus:ring-2 focus:ring-offset-2 focus:ring-purple-500"
                      >
                        Download All as ZIP
                      </button>
                    </div>
                  </div>

                  {/* Preview Section */}
                  <div>
                    <h3 className="text-lg font-semibold mb-2 text-gray-900">
                      Preview: {sheetsData[selectedSheet].name}
                    </h3>
                    <p className="text-sm text-gray-500 mb-4">
                      Showing first 100 rows of {sheetsData[selectedSheet].rowCount} total rows
                    </p>
                    <div className="overflow-x-auto border rounded-lg bg-white">
                      <table className="min-w-full divide-y divide-gray-200">
                        <tbody className="divide-y divide-gray-200">
                          {sheetsData[selectedSheet].data.slice(0, 100).map((row, rowIndex) => (
                            <tr 
                              key={rowIndex} 
                              className={rowIndex === 0 
                                ? "bg-gray-50 font-medium" 
                                : "hover:bg-gray-50 transition-colors"}
                            >
                              {row.map((cell, cellIndex) => (
                                <td key={cellIndex} className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Features Section */}
          <section id="features" className="py-12">
            <h2 className="text-3xl font-bold text-gray-900 mb-8">Features</h2>
            <div className="grid md:grid-cols-3 gap-6">
              <div className="bg-white p-6 rounded-lg shadow">
                <h3 className="text-xl font-semibold mb-2">Multiple Sheets</h3>
                <p className="text-gray-600">Convert all sheets at once or select individual sheets for conversion.</p>
              </div>
              <div className="bg-white p-6 rounded-lg shadow">
                <h3 className="text-xl font-semibold mb-2">Privacy First</h3>
                <p className="text-gray-600">All conversion happens in your browser. Your files never leave your device.</p>
              </div>
              <div className="bg-white p-6 rounded-lg shadow">
                <h3 className="text-xl font-semibold mb-2">Fast & Free</h3>
                <p className="text-gray-600">Convert files up to 50MB instantly. Always free to use.</p>
              </div>
            </div>
          </section>

          {/* How It Works Section */}
          <section id="how-it-works" className="py-12">
            <h2 className="text-3xl font-bold text-gray-900 mb-8">How It Works</h2>
            <div className="grid md:grid-cols-4 gap-6">
              <div className="text-center">
                <div className="w-12 h-12 bg-blue-100 rounded-full flex items-center justify-center mx-auto mb-4">
                  <span className="text-blue-600 font-bold">1</span>
                </div>
                <h3 className="font-semibold mb-2">Upload File</h3>
                <p className="text-gray-600">Select your XLSX file</p>
              </div>
              <div className="text-center">
                <div className="w-12 h-12 bg-blue-100 rounded-full flex items-center justify-center mx-auto mb-4">
                  <span className="text-blue-600 font-bold">2</span>
                </div>
                <h3 className="font-semibold mb-2">Preview</h3>
                <p className="text-gray-600">Review your data</p>
              </div>
              <div className="text-center">
                <div className="w-12 h-12 bg-blue-100 rounded-full flex items-center justify-center mx-auto mb-4">
                  <span className="text-blue-600 font-bold">3</span>
                </div>
                <h3 className="font-semibold mb-2">Select Sheets</h3>
                <p className="text-gray-600">Choose sheets to convert</p>
              </div>
              <div className="text-center">
                <div className="w-12 h-12 bg-blue-100 rounded-full flex items-center justify-center mx-auto mb-4">
                  <span className="text-blue-600 font-bold">4</span>
                </div>
                <h3 className="font-semibold mb-2">Download</h3>
                <p className="text-gray-600">Get your CSV files</p>
              </div>
            </div>
          </section>
        </main>

        {/* Footer */}
        <footer className="bg-gray-50 border-t border-gray-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
            <div className="grid md:grid-cols-3 gap-8">
              <div>
                <h2 className="text-sm font-semibold text-gray-400 uppercase tracking-wider">Product</h2>
                <ul className="mt-4 space-y-4">
                  <li>
                    <a href="#features" className="text-base text-gray-500 hover:text-gray-900">
                      Features
                    </a>
                  </li>
                  <li>
                    <a href="#how-it-works" className="text-base text-gray-500 hover:text-gray-900">
                      How it works
                    </a>
                  </li>
                </ul>
              </div>
              <div>
                <h2 className="text-sm font-semibold text-gray-400 uppercase tracking-wider">Support</h2>
                <ul className="mt-4 space-y-4">
                  <li>
                    <Link to="/privacy-policy" className="text-base text-gray-500 hover:text-gray-900">
                      Privacy Policy
                    </Link>
                  </li>
                  <li>
                    <Link to="/terms-and-conditions" className="text-base text-gray-500 hover:text-gray-900">
                      Terms of Service
                    </Link>
                  </li>
                  <li>
                    <button onClick={openConsentBanner} className="text-base text-gray-500 hover:text-gray-900">
                      Cookie settings
                    </button>
                  </li>
                </ul>
              </div>
              <div id="contact">
                <h2 className="text-sm font-semibold text-gray-400 uppercase tracking-wider">Contact</h2>
                <p className="mt-4 text-base text-gray-500">
                  Questions? Reach out at{' '}
                  <a href="mailto:contact@xlsx2csv.com" className="text-blue-600 hover:text-blue-500">
                    contact@xlsx2csv.com
                  </a>
                </p>
              </div>
            </div>
            <div className="mt-8 border-t border-gray-200 pt-8">
              <p className="text-base text-gray-400 text-center">
                &copy; {new Date().getFullYear()} XLSX Converter. All rights reserved.
              </p>
            </div>
          </div>
        </footer>
      </div>
    </>
  );
};

export default XLSXConverter;